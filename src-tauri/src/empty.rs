use std::fs;
use std::path::{Path, PathBuf};

use rayon::prelude::*;
use serde::Serialize;

use crate::guard::Protection;
use crate::scan::is_link;

/// Folders whose content is the tool's own business: never descended, so never reported empty.
const SKIP_DIRS: &[&str] = &["node_modules"];
const MAX_ITEMS: usize = 5_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EmptyKind {
    Folder,
    Link,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmptyItem {
    pub path: String,
    pub kind: EmptyKind,
}

/// Link whose target no longer exists. Re-checked right before removal: it may have been fixed.
pub fn is_dangling(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| is_link(&m))
        && fs::metadata(path).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
}

/// Folders holding no file at all (only other empty folders) and dangling links under `root`.
/// Only the topmost empty folder of a chain is reported: removing it removes the rest.
pub fn find(root: &Path) -> Vec<EmptyItem> {
    let mut found = Vec::new();
    let protection = Protection::new();
    walk(root, true, &protection, &mut found);
    // The guard refuses these later (an empty Music folder, a link of the OS): never offer them.
    found.retain(|i| {
        let path = Path::new(&i.path);
        match i.kind {
            EmptyKind::Folder => !protection.is_protected(path),
            EmptyKind::Link => !path.parent().is_none_or(|p| protection.holds_os_links(p)),
        }
    });
    found.sort_unstable_by(|a, b| a.path.cmp(&b.path));
    found.truncate(MAX_ITEMS);
    found
}

/// Re-checked right before an empty folder is removed: removal is recursive, so anything put there
/// after the search would go with it.
pub fn still_empty(dir: &Path) -> bool {
    fs::symlink_metadata(dir).is_ok_and(|m| m.is_dir() && !is_link(&m))
        && walk(dir, false, &Protection::new(), &mut Vec::new())
}

/// True when `dir` is empty in the above sense; its empty subfolders are then left for the caller
/// to report as part of it. Anything unreadable counts as not empty.
fn walk(dir: &Path, is_root: bool, protection: &Protection, out: &mut Vec<EmptyItem>) -> bool {
    let Ok(rd) = fs::read_dir(dir) else {
        return false;
    };
    let mut keeps = false;
    let mut subdirs = Vec::new();
    for entry in rd {
        let Ok(e) = entry else {
            keeps = true;
            continue;
        };
        let Ok(m) = e.metadata() else {
            keeps = true;
            continue;
        };
        let path = e.path();
        if is_link(&m) {
            keeps = true;
            if is_dangling(&path) {
                out.push(EmptyItem {
                    path: path.to_string_lossy().into_owned(),
                    kind: EmptyKind::Link,
                });
            }
        } else if m.is_dir()
            && !SKIP_DIRS.iter().any(|s| e.file_name() == **s)
            && !protection.is_program_owned(&path)
        {
            subdirs.push(path);
        } else {
            keeps = true;
        }
    }
    let results: Vec<(PathBuf, bool, Vec<EmptyItem>)> = subdirs
        .into_par_iter()
        .map(|d| {
            let mut sub = Vec::new();
            let empty = walk(&d, false, protection, &mut sub);
            (d, empty, sub)
        })
        .collect();
    let all_empty = !keeps && results.iter().all(|(_, empty, _)| *empty);
    // The scan root itself is never reported, so its direct empty children cannot collapse into it.
    let collapse = !is_root && all_empty;
    for (d, empty, sub) in results {
        out.extend(sub);
        if empty && !collapse {
            out.push(EmptyItem {
                path: d.to_string_lossy().into_owned(),
                kind: EmptyKind::Folder,
            });
        }
    }
    all_empty
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folders_that_belong_to_programs_are_not_searched_unless_chosen() {
        let t = tempfile::tempdir().unwrap();
        for d in [".config/app/void", "AppData/Local/app/void", "work/void"] {
            fs::create_dir_all(t.path().join(d)).unwrap();
        }
        // Chromium marks a running profile with a dangling `SingletonLock` link.
        #[cfg(unix)]
        std::os::unix::fs::symlink("host-123", t.path().join(".config/app/SingletonLock")).unwrap();
        fs::write(t.path().join("work/notes.txt"), "x").unwrap();

        let found = find(t.path());
        assert_eq!(found.len(), 1, "{found:?}");
        assert!(Path::new(&found[0].path).ends_with("work/void"));
        // Picking such a folder on purpose still searches it.
        assert!(!find(&t.path().join(".config")).is_empty());
    }

    #[test]
    fn a_folder_that_gained_a_file_is_no_longer_empty() {
        let tmp = tempfile::tempdir().unwrap();
        let out = tmp.path().join("out");
        fs::create_dir_all(out.join("nested")).unwrap();
        assert!(still_empty(&out));
        fs::write(out.join("nested/new.txt"), b"work").unwrap();
        assert!(!still_empty(&out));
        assert!(!still_empty(&tmp.path().join("missing")));
    }

    fn paths(items: &[EmptyItem], kind: EmptyKind) -> Vec<String> {
        items
            .iter()
            .filter(|i| i.kind == kind)
            .map(|i| {
                i.path
                    .rsplit(['/', '\\'])
                    .next()
                    .unwrap_or_default()
                    .to_string()
            })
            .collect()
    }

    #[test]
    fn reports_only_the_topmost_empty_folder() {
        let t = tempfile::tempdir().unwrap();
        fs::create_dir_all(t.path().join("a/b/c")).unwrap();
        fs::create_dir_all(t.path().join("keep/empty")).unwrap();
        fs::write(t.path().join("keep/file.txt"), "x").unwrap();
        let found = find(t.path());
        assert_eq!(paths(&found, EmptyKind::Folder), ["a", "empty"]);
    }

    #[test]
    fn reports_empty_children_when_root_has_only_empty_folders() {
        let t = tempfile::tempdir().unwrap();
        fs::create_dir_all(t.path().join("a/b/c")).unwrap();
        fs::create_dir_all(t.path().join("empty")).unwrap();
        let found = find(t.path());
        assert_eq!(paths(&found, EmptyKind::Folder), ["a", "empty"]);
    }

    #[test]
    fn skips_git_and_node_modules() {
        let t = tempfile::tempdir().unwrap();
        fs::create_dir_all(t.path().join("p/.git/refs/heads")).unwrap();
        fs::create_dir_all(t.path().join("p/node_modules/x")).unwrap();
        assert!(find(t.path()).is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn finds_dangling_links_only() {
        let t = tempfile::tempdir().unwrap();
        fs::write(t.path().join("real"), "x").unwrap();
        std::os::unix::fs::symlink(t.path().join("real"), t.path().join("ok")).unwrap();
        std::os::unix::fs::symlink(t.path().join("gone"), t.path().join("broken")).unwrap();
        let found = find(t.path());
        assert_eq!(paths(&found, EmptyKind::Link), ["broken"]);
        assert!(paths(&found, EmptyKind::Folder).is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn unreadable_target_is_not_reported_as_dangling() {
        use std::os::unix::fs::{symlink, PermissionsExt};
        let tmp = tempfile::tempdir().unwrap();
        let locked = tmp.path().join("locked");
        std::fs::create_dir(&locked).unwrap();
        std::fs::write(locked.join("target"), b"x").unwrap();
        let link = tmp.path().join("link");
        symlink(locked.join("target"), &link).unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
        let dangling = is_dangling(&link);
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(
            !dangling,
            "a link whose target exists must never be deleted"
        );
    }
}
