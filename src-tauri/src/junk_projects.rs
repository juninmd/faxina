//! Manifest-backed project locations on every mounted volume. Only backend-listed volume roots
//! may be mount-point reparse directories; links below those roots are never followed.
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use rayon::prelude::*;

use crate::{guard::Protection, junk::JunkProgress, junk_defs::Base, scan::is_link};

/// Ecosystems recognised by a manifest file in the project root. Each owns a few folders that
/// the toolchain recreates (see `junk_optin_defs`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Marker {
    Gradle,
    Maven,
    Flutter,
    Composer,
    Terraform,
    Dotnet,
    Haskell,
    Elixir,
    Zig,
}

fn ends_with_ignore_ascii_case(s: &str, suffix: &str) -> bool {
    s.len() >= suffix.len()
        && s.as_bytes()[s.len() - suffix.len()..].eq_ignore_ascii_case(suffix.as_bytes())
}

/// Manifest names are matched exactly (case-sensitive); .NET project files by extension.
fn markers_for(name: &str) -> &'static [Marker] {
    match name {
        "build.gradle" | "build.gradle.kts" => &[Marker::Gradle],
        "pom.xml" => &[Marker::Maven],
        "pubspec.yaml" => &[Marker::Flutter],
        "composer.json" => &[Marker::Composer],
        ".terraform.lock.hcl" => &[Marker::Terraform],
        "stack.yaml" | "cabal.project" => &[Marker::Haskell],
        "mix.exs" => &[Marker::Elixir],
        "build.zig" => &[Marker::Zig],
        _ if ends_with_ignore_ascii_case(name, ".csproj")
            || ends_with_ignore_ascii_case(name, ".fsproj")
            || ends_with_ignore_ascii_case(name, ".vbproj") =>
        {
            &[Marker::Dotnet]
        }
        _ => &[],
    }
}

/// Caches Python recreates next to the sources; `project-python-caches` removes them.
pub const PYTHON_CACHES: &[&str] = &["__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache"];

#[derive(Default)]
pub struct Projects {
    node: Vec<PathBuf>,
    rust: Vec<PathBuf>,
    python: Vec<PathBuf>,
    marked: HashMap<Marker, Vec<PathBuf>>,
    /// Model stores discovered by `junk_models`; empty for the test constructor.
    models: Vec<PathBuf>,
    /// Cargo target directories discovered by `junk_builds`.
    build_caches: Vec<PathBuf>,
    /// Package-manager stores discovered by `junk_builds`.
    package_stores: Vec<PathBuf>,
}

struct Discovery<'a> {
    protection: Protection,
    mounts: &'a [PathBuf],
    excluded: &'a HashSet<PathBuf>,
    progress: &'a JunkProgress,
}

impl Projects {
    pub fn discover(progress: &JunkProgress) -> Self {
        let roots = crate::disks::list_disks()
            .into_iter()
            .map(|d| PathBuf::from(d.mount))
            .collect::<Vec<_>>();
        let excluded = crate::junk_defs::definitions()
            .iter()
            .flat_map(|d| {
                crate::junk::base_dirs(d.base)
                    .into_iter()
                    .flat_map(move |base| {
                        d.rules
                            .iter()
                            .flat_map(move |r| crate::junk::expand(&base, r.path))
                    })
            })
            .collect();
        let mut projects =
            Self::from_roots_excluding(&roots, &excluded, progress).with_volume_stores(&roots);
        // The fixed definitions already list home stores such as `~/.pnpm-store`; listing them again double counts.
        projects.package_stores =
            crate::junk_builds::without_listed(projects.package_stores, &excluded);
        projects
    }

    /// Volume stores found next to the projects: model caches, Cargo targets and package stores.
    /// Only `discover` fills them, so tests that build a fake tree never read the real disks.
    pub fn with_volume_stores(mut self, roots: &[PathBuf]) -> Self {
        self.models = crate::junk_models::discover(roots);
        let stores = crate::junk_builds::discover(roots);
        self.build_caches = stores.build;
        self.package_stores = stores.packages;
        self
    }

    #[cfg(test)]
    pub(crate) fn from_roots(roots: &[PathBuf]) -> Self {
        Self::from_roots_excluding(roots, &HashSet::new(), &JunkProgress::default())
    }

    fn from_roots_excluding(
        roots: &[PathBuf],
        excluded: &HashSet<PathBuf>,
        progress: &JunkProgress,
    ) -> Self {
        let ctx = Discovery {
            protection: Protection::new(),
            mounts: roots,
            excluded,
            progress,
        };
        let mut projects = roots
            .par_iter()
            .map(|root| {
                let mut found = Self::default();
                found.walk(root, false, 0, &ctx);
                found
            })
            .reduce(Self::default, |mut a, b| {
                a.merge(b);
                a
            });
        for paths in [&mut projects.node, &mut projects.rust, &mut projects.python]
            .into_iter()
            .chain(projects.marked.values_mut())
        {
            paths.sort();
            paths.dedup();
        }
        projects
    }

    fn merge(&mut self, other: Self) {
        self.node.extend(other.node);
        self.rust.extend(other.rust);
        self.python.extend(other.python);
        for (marker, paths) in other.marked {
            self.marked.entry(marker).or_default().extend(paths);
        }
    }

    pub fn roots(&self, base: Base) -> &[PathBuf] {
        match base {
            Base::NodeProjects => &self.node,
            Base::RustProjects => &self.rust,
            Base::PythonProjects => &self.python,
            Base::Marked(marker) => self.marked.get(&marker).map_or(&[], Vec::as_slice),
            Base::ModelStores => &self.models,
            Base::BuildCaches => &self.build_caches,
            Base::PackageStores => &self.package_stores,
            _ => &[],
        }
    }

    fn walk(&mut self, dir: &Path, python: bool, depth: usize, ctx: &Discovery<'_>) {
        if depth > crate::scan::MAX_DEPTH
            || ctx.progress.cancelled()
            || (depth == 0 && !fs::metadata(dir).is_ok_and(|m| m.is_dir()))
        {
            return;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        ctx.progress
            .folders
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        // Single metadata pass: classify regular files in place and queue only non-link subdirs.
        // On Windows DirEntry caches the listing's attributes, including all reparse tags.
        let mut has_node = false;
        let mut has_rust = false;
        let mut own_python = false;
        let mut python_cache = false;
        let mut subdirs = Vec::new();
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if is_link(&meta) {
                continue;
            }
            if meta.is_file() {
                let name = entry.file_name();
                let name = name.to_string_lossy();
                for marker in markers_for(&name) {
                    let found = self.marked.entry(*marker).or_default();
                    if found.last().map(PathBuf::as_path) != Some(dir) {
                        found.push(dir.to_path_buf());
                    }
                }
                match name.as_ref() {
                    "package.json" => has_node = true,
                    "Cargo.toml" => has_rust = true,
                    "pyproject.toml" | "setup.py" | "requirements.txt" => own_python = true,
                    _ => {}
                }
            } else if meta.is_dir() {
                python_cache |= PYTHON_CACHES
                    .iter()
                    .any(|c| entry.file_name().eq_ignore_ascii_case(c));
                subdirs.push(entry);
            }
        }
        let has_python = python || own_python;
        if has_node {
            self.node.push(dir.to_path_buf());
        }
        if has_rust {
            self.rust.push(dir.to_path_buf());
        }
        // Below a Python project only folders holding a cache are roots: a manifest in the home
        // folder used to list every folder of the drive, and the analysis never finished.
        if own_python || (python && python_cache) {
            self.python.push(dir.to_path_buf());
        }

        let nested = subdirs
            .into_par_iter()
            .filter_map(|entry| {
                let path = entry.path();
                let name = entry.file_name().to_string_lossy().to_lowercase();
                // Do not descend into generated trees, installed software, OS data, or credentials.
                // Generic cache/tmp/temp directories remain ordinary user folders.
                if matches!(
                    name.as_str(),
                    ".git"
                        | "node_modules"
                        | "target"
                        | ".venv"
                        | "venv"
                        | "__pycache__"
                        | ".pytest_cache"
                        | ".mypy_cache"
                        | ".ruff_cache"
                        | ".next"
                        | ".angular"
                        | ".parcel-cache"
                        | ".turbo"
                        | ".gradle"
                        | ".dart_tool"
                        | ".terraform"
                        | ".stack-work"
                        | "dist-newstyle"
                        | ".zig-cache"
                        | "zig-out"
                        | "windows"
                        // Installed apps and extensions (VS Code, Electron) ship their own
                        // package.json and node_modules: not the user's projects.
                        | "appdata"
                        | "program files"
                        | "program files (x86)"
                        | "programdata"
                        | "$recycle.bin"
                        | "system volume information"
                        | ".ssh"
                        | ".aws"
                        | ".azure"
                ) || installed_packages(&path, &name)
                    || (cfg!(unix)
                        && depth == 0
                        && matches!(name.as_str(), "proc" | "sys" | "dev" | "run"))
                    || ctx.mounts.iter().any(|m| m == &path)
                    || ctx.protection.is_system(&path)
                    || ctx.excluded.contains(&path)
                {
                    return None;
                }
                // Known personal folders are protected as delete targets, but may contain projects.
                // Check protection on targets in the resolver, rather than pruning those ancestors.
                let mut found = Self::default();
                found.walk(&path, has_python, depth + 1, ctx);
                Some(found)
            })
            .reduce(Self::default, |mut a, b| {
                a.merge(b);
                a
            });
        self.merge(nested);
    }
}

/// Editor extensions (`~/.vscode/extensions`, `~/.cursor/extensions`), global package installs
/// (bun, Yarn, pnpm) and macOS app bundles ship a package.json and node_modules that no install
/// in a project folder brings back: removing them breaks the program, so they are not projects.
fn installed_packages(path: &Path, name: &str) -> bool {
    let parent = path
        .parent()
        .and_then(Path::file_name)
        .map(|n| n.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    (name == "extensions" && parent.starts_with('.'))
        || (name == "global" && matches!(parent.as_str(), "install" | "yarn" | "pnpm"))
        || (name.ends_with(".app") && path.join("Contents").is_dir())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skips_locations_already_covered_by_app_rules_and_visits_nested_mounts_once() {
        let volume = tempfile::tempdir().unwrap();
        let nested = volume.path().join("mounted");
        let covered = volume.path().join("app-cache");
        for dir in [&nested, &covered] {
            fs::create_dir_all(dir).unwrap();
            fs::write(dir.join("package.json"), "{}").unwrap();
        }
        let projects = Projects::from_roots_excluding(
            &[volume.path().into(), nested.clone()],
            &HashSet::from([covered]),
            &JunkProgress::default(),
        );
        assert_eq!(projects.node, [nested]);
    }

    #[test]
    fn a_python_manifest_high_up_lists_only_folders_holding_a_python_cache() {
        // A `requirements.txt` left in the home folder used to turn every folder below it into
        // a Python root: millions on a full drive, each probed per rule, and the analysis never ended.
        let volume = tempfile::tempdir().unwrap();
        fs::write(volume.path().join("requirements.txt"), "").unwrap();
        for i in 0..50 {
            fs::create_dir_all(volume.path().join(format!("docs/{i}/deeper"))).unwrap();
        }
        let package = volume.path().join("src/pkg");
        fs::create_dir_all(package.join("__pycache__")).unwrap();
        let projects = Projects::from_roots(&[volume.path().into()]);
        assert_eq!(projects.python, [volume.path().to_path_buf(), package]);
    }

    #[test]
    fn a_cancelled_analysis_stops_walking_and_counts_what_it_saw() {
        let volume = tempfile::tempdir().unwrap();
        fs::create_dir_all(volume.path().join("app")).unwrap();
        fs::write(volume.path().join("app/package.json"), "{}").unwrap();
        let progress = JunkProgress::default();
        let found =
            Projects::from_roots_excluding(&[volume.path().into()], &HashSet::new(), &progress);
        assert_eq!(found.node, [volume.path().join("app")]);
        assert_eq!(
            progress.folders.load(std::sync::atomic::Ordering::Relaxed),
            2
        );
        progress
            .cancel
            .store(true, std::sync::atomic::Ordering::Relaxed);
        let stopped =
            Projects::from_roots_excluding(&[volume.path().into()], &HashSet::new(), &progress);
        assert!(stopped.node.is_empty());
    }

    #[test]
    fn installed_extensions_under_app_data_are_not_projects() {
        let volume = tempfile::tempdir().unwrap();
        let extension = volume.path().join("u/AppData/Roaming/Code/extensions/foo");
        fs::create_dir_all(extension.join("node_modules")).unwrap();
        fs::write(extension.join("package.json"), "{}").unwrap();
        assert!(Projects::from_roots(&[volume.path().into()])
            .node
            .is_empty());
    }

    #[test]
    fn installed_extensions_global_packages_and_app_bundles_are_not_projects() {
        let volume = tempfile::tempdir().unwrap();
        for installed in [
            "u/.vscode/extensions/ms.ext-1.0",
            "u/.cursor/extensions/a.b-2",
            "u/.bun/install/global",
            "u/.config/yarn/global",
            "u/.local/share/pnpm/global/5",
            "u/Downloads/Code.app/Contents/Resources/app",
        ] {
            let dir = volume.path().join(installed);
            fs::create_dir_all(dir.join("node_modules")).unwrap();
            fs::write(dir.join("package.json"), "{}").unwrap();
        }
        // A project folder that only happens to share a name is still found.
        let project = volume.path().join("u/code/extensions");
        fs::create_dir_all(&project).unwrap();
        fs::write(project.join("package.json"), "{}").unwrap();
        assert_eq!(
            Projects::from_roots(&[volume.path().into()]).node,
            [project]
        );
    }

    #[test]
    fn discovers_projects_on_multiple_volumes_without_treating_generic_folders_as_junk() {
        let first = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        for (root, marker, cache) in [
            (first.path(), "package.json", "node_modules"),
            (second.path(), "Cargo.toml", "target"),
            (second.path(), "pyproject.toml", "nested/__pycache__"),
        ] {
            let project = root.join(marker.replace('.', "-"));
            fs::create_dir_all(project.join(cache)).unwrap();
            fs::write(project.join(marker), "").unwrap();
        }
        fs::create_dir_all(second.path().join("personal/target")).unwrap();
        fs::create_dir_all(first.path().join("deps/node_modules/hidden")).unwrap();
        fs::write(first.path().join("deps/node_modules/hidden/Cargo.toml"), "").unwrap();
        let projects = Projects::from_roots(&[first.path().into(), second.path().into()]);
        assert_eq!(projects.node, [first.path().join("package-json")]);
        assert_eq!(projects.rust, [second.path().join("Cargo-toml")]);
        assert!(projects
            .python
            .contains(&second.path().join("pyproject-toml/nested")));
    }

    #[test]
    fn discovers_projects_by_manifest_and_ignores_unmarked_folders() {
        let volume = tempfile::tempdir().unwrap();
        for (dir, manifest) in [
            ("gradle", "build.gradle.kts"),
            ("maven", "pom.xml"),
            ("flutter", "pubspec.yaml"),
            ("php", "composer.json"),
            ("infra", ".terraform.lock.hcl"),
            ("dotnet", "App.CSPROJ"),
            ("hs", "stack.yaml"),
            ("ex", "mix.exs"),
            ("zig", "build.zig"),
        ] {
            fs::create_dir_all(volume.path().join(dir)).unwrap();
            fs::write(volume.path().join(dir).join(manifest), "").unwrap();
        }
        fs::create_dir_all(volume.path().join("plain/build")).unwrap();
        // A generated tree is never searched for nested projects.
        fs::create_dir_all(volume.path().join("gradle/.gradle/inner")).unwrap();
        fs::write(volume.path().join("gradle/.gradle/inner/pom.xml"), "").unwrap();
        let projects = Projects::from_roots(&[volume.path().into()]);
        for (marker, dir) in [
            (Marker::Gradle, "gradle"),
            (Marker::Maven, "maven"),
            (Marker::Flutter, "flutter"),
            (Marker::Composer, "php"),
            (Marker::Terraform, "infra"),
            (Marker::Dotnet, "dotnet"),
            (Marker::Haskell, "hs"),
            (Marker::Elixir, "ex"),
            (Marker::Zig, "zig"),
        ] {
            assert_eq!(
                projects.roots(Base::Marked(marker)),
                [volume.path().join(dir)],
                "{marker:?}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn ignores_linked_projects() {
        let volume = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        fs::write(outside.path().join("Cargo.toml"), "").unwrap();
        std::os::unix::fs::symlink(outside.path(), volume.path().join("linked")).unwrap();
        assert!(Projects::from_roots(&[volume.path().into()])
            .rust
            .is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn cached_directory_attributes_still_reject_junctions() {
        let volume = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        fs::write(outside.path().join("Cargo.toml"), "").unwrap();
        let result = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(volume.path().join("linked"))
            .arg(outside.path())
            .output()
            .unwrap();
        assert!(result.status.success());
        assert!(Projects::from_roots(&[volume.path().into()])
            .rust
            .is_empty());
        // A volume directory supplied as an explicit backend root must still be scanned.
        assert_eq!(
            Projects::from_roots(&[volume.path().join("linked")]).rust,
            [volume.path().join("linked")]
        );
    }
}
