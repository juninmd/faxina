//! Regenerable stores on every volume that are not a model cache: Cargo target directories
//! (`CARGO_TARGET_DIR`, e.g. `D:\cargo-build-cache`) and package-manager stores (`.pnpm-store`).
//!
//! Detection trusts the layout, not the name alone: a Cargo cache carries `CACHEDIR.TAG` and
//! `.rustc_info.json`, and a project's own `target/` is left to the project discovery.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use rayon::prelude::*;

use crate::junk_models::SKIP_VOLUME_NAMES;
use crate::scan::is_link;

/// How deep below a volume root a store may live.
const MAX_DEPTH: usize = 3;
/// How deep inside a candidate folder its Cargo markers may sit (`cargo-build-cache/15/...`).
const MARKER_DEPTH: usize = 2;

/// Exact names of global package stores found on a volume root.
const PACKAGE_STORE_NAMES: &[&str] = &[
    ".pnpm-store",
    "pnpm-store",
    ".yarn-cache",
    "yarn-cache",
    ".npm-cache",
    "npm-cache",
];

/// Words a Cargo build cache folder usually carries.
const BUILD_WORDS: &[&str] = &["cache", "build", "target", "artifact"];

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Stores {
    /// Cargo target directories, wiped by `whole("")`.
    pub build: Vec<PathBuf>,
    /// Package-manager stores, wiped by `whole("")`.
    pub packages: Vec<PathBuf>,
}

pub fn discover(volumes: &[PathBuf]) -> Stores {
    let mut stores = volumes
        .par_iter()
        .map(|volume| {
            let mut found = Stores::default();
            walk(volume, 0, &mut found);
            found
        })
        .reduce(Stores::default, |mut a, b| {
            a.build.extend(b.build);
            a.packages.extend(b.packages);
            a
        });
    for paths in [&mut stores.build, &mut stores.packages] {
        paths.sort();
        paths.dedup();
    }
    stores
}

fn walk(dir: &Path, depth: usize, out: &mut Stores) {
    if depth >= MAX_DEPTH {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut subdirs = Vec::new();
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if is_link(&meta) || !meta.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_lowercase();
        if SKIP_VOLUME_NAMES.contains(&name.as_str()) {
            continue;
        }
        let path = entry.path();
        if PACKAGE_STORE_NAMES.contains(&name.as_str()) {
            out.packages.push(path);
            continue;
        }
        if is_build_cache(&path, &name) {
            out.build.push(path);
            // A cache owns everything below it; nested folders are not separate stores.
            continue;
        }
        subdirs.push(path);
    }
    for subdir in subdirs {
        walk(&subdir, depth + 1, out);
    }
}

fn is_build_cache(dir: &Path, name: &str) -> bool {
    // A project's own `target/` next to its manifest is already offered by the project discovery.
    if dir
        .parent()
        .is_some_and(|parent| parent.join("Cargo.toml").is_file())
    {
        return false;
    }
    let cargo_name = name.contains("cargo") || name.contains("rust");
    let cache_word = BUILD_WORDS.iter().any(|word| name.contains(word));
    if cargo_name && cache_word && has_rust_marker(dir, MARKER_DEPTH) {
        return true;
    }
    // Unnamed cache: CACHEDIR.TAG plus Rust's own probe is as explicit as Cargo gets.
    dir.join("CACHEDIR.TAG").is_file() && dir.join(".rustc_info.json").is_file()
}

/// `CACHEDIR.TAG` or `.rustc_info.json`, directly or inside the hash folders Cargo keeps.
fn has_rust_marker(dir: &Path, depth: usize) -> bool {
    if dir.join("CACHEDIR.TAG").is_file() || dir.join(".rustc_info.json").is_file() {
        return true;
    }
    if depth == 0 {
        return false;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    entries.flatten().any(|entry| {
        let Ok(meta) = entry.metadata() else {
            return false;
        };
        !is_link(&meta) && meta.is_dir() && has_rust_marker(&entry.path(), depth - 1)
    })
}

/// Drops the package stores that a fixed definition already lists, so one folder is counted once.
pub(crate) fn without_listed(found: Vec<PathBuf>, listed: &HashSet<PathBuf>) -> Vec<PathBuf> {
    found
        .into_iter()
        .filter(|store| !listed.contains(store))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dirs(path: &Path) {
        fs::create_dir_all(path).unwrap();
    }

    fn cargo_cache(path: &Path) {
        dirs(path);
        fs::write(
            path.join("CACHEDIR.TAG"),
            "Signature: 8a477f597d28d172789f06886806bc55",
        )
        .unwrap();
        fs::write(path.join(".rustc_info.json"), "{}").unwrap();
    }

    #[test]
    fn finds_a_named_cargo_cache_with_nested_markers() {
        let volume = tempfile::tempdir().unwrap();
        let store = volume.path().join("cargo-build-cache");
        dirs(&store.join("15"));
        fs::write(store.join("15/CACHEDIR.TAG"), "Signature").unwrap();
        fs::write(store.join("15/.rustc_info.json"), "{}").unwrap();
        let found = discover(&[volume.path().to_path_buf()]);
        assert_eq!(found.build, vec![store]);
        assert!(found.packages.is_empty());
    }

    #[test]
    fn finds_an_unnamed_cache_with_the_rust_markers() {
        let volume = tempfile::tempdir().unwrap();
        let store = volume.path().join("builds/target");
        cargo_cache(&store);
        assert_eq!(discover(&[volume.path().to_path_buf()]).build, vec![store]);
    }

    #[test]
    fn leaves_a_project_target_to_the_project_discovery() {
        let volume = tempfile::tempdir().unwrap();
        let project = volume.path().join("app");
        dirs(&project);
        fs::write(project.join("Cargo.toml"), "[package]").unwrap();
        cargo_cache(&project.join("target"));
        assert!(discover(&[volume.path().to_path_buf()]).build.is_empty());
    }

    #[test]
    fn finds_package_stores_and_skips_personal_trees() {
        let volume = tempfile::tempdir().unwrap();
        dirs(&volume.path().join(".pnpm-store/v10"));
        cargo_cache(&volume.path().join("Documents/cargo-build-cache"));
        let found = discover(&[volume.path().to_path_buf()]);
        assert_eq!(found.packages, vec![volume.path().join(".pnpm-store")]);
        assert!(found.build.is_empty());
    }

    #[test]
    fn lists_a_nested_cache_once() {
        let volume = tempfile::tempdir().unwrap();
        let store = volume.path().join("cargo-build-cache");
        cargo_cache(&store);
        cargo_cache(&store.join("nested"));
        assert_eq!(discover(&[volume.path().to_path_buf()]).build, vec![store]);
    }

    #[test]
    fn a_store_already_listed_by_a_fixed_definition_is_not_listed_twice() {
        let home = PathBuf::from("/home/user/.pnpm-store");
        let data = PathBuf::from("/data/.pnpm-store");
        let listed: HashSet<PathBuf> = [home.clone()].into_iter().collect();
        assert_eq!(
            without_listed(vec![home, data.clone()], &listed),
            vec![data]
        );
    }
}
