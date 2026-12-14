//! Installers, disk images and archives left in the Downloads folder for months. Reads only the
//! in-memory scan; nothing here touches the disk or deletes. These are the user's own files, so
//! the UI never pre-selects them and removal goes through `delete_paths` and its guard.

use std::path::{Path, PathBuf};

use crate::model::{BigFile, Kind, Node};
use crate::view;

/// Upper bound on the rows sent to the webview.
const MAX_ROWS: usize = 500;

/// Kinds that are usually a one-off download: setup programs, disk images and archives.
fn forgettable(kind: Kind) -> bool {
    matches!(kind, Kind::Apps | Kind::Archives)
}

/// Files under `downloads` (which must sit inside the scanned `root`) of a forgettable kind,
/// unchanged for at least `min_secs`, biggest first. Empty when the scan does not cover the folder.
pub fn forgotten(
    tree: &Node,
    root: &Path,
    downloads: &Path,
    now: u64,
    min_secs: u64,
    keep: impl Fn(&Path) -> bool,
) -> Vec<BigFile> {
    let Some(segs) = view::relative(root, downloads) else {
        return Vec::new();
    };
    let Some(node) = view::find(tree, &segs) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    collect(
        node,
        downloads.to_path_buf(),
        now,
        min_secs,
        &keep,
        &mut out,
    );
    out.sort_unstable_by(|a, b| b.size.cmp(&a.size).then_with(|| a.path.cmp(&b.path)));
    out.truncate(MAX_ROWS);
    out
}

fn collect(
    node: &Node,
    path: PathBuf,
    now: u64,
    min_secs: u64,
    keep: &dyn Fn(&Path) -> bool,
    out: &mut Vec<BigFile>,
) {
    if node.grouped {
        return;
    }
    if !node.is_dir {
        // An unknown mtime (0) is not "old": it must never put a file on the list.
        let old = node.modified > 0 && now.saturating_sub(node.modified) >= min_secs;
        if old && forgettable(node.kind) && keep(&path) {
            out.push(BigFile {
                path: path.to_string_lossy().into_owned(),
                name: node.name.clone(),
                size: node.size,
                modified: node.modified,
                kind: node.kind,
            });
        }
        return;
    }
    for c in &node.children {
        collect(c, path.join(&c.name), now, min_secs, keep, out);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: u64 = 24 * 3600;
    const NOW: u64 = 1000 * DAY;

    fn dir(name: &str, children: Vec<Node>) -> Node {
        let mut n = Node::file(
            name.into(),
            children.iter().map(|c| c.size).sum(),
            0,
            Kind::Other,
        );
        n.is_dir = true;
        n.files = children.len() as u64;
        n.children = children;
        n
    }

    fn file(name: &str, size: u64, age_days: u64, kind: Kind) -> Node {
        Node::file(name.into(), size, NOW - age_days * DAY, kind)
    }

    fn sample() -> Node {
        dir(
            "u",
            vec![
                dir(
                    "Downloads",
                    vec![
                        file("setup.exe", 300, 400, Kind::Apps),
                        file("distro.iso", 900, 200, Kind::Archives),
                        file("fresh.zip", 500, 3, Kind::Archives),
                        file("photo.jpg", 800, 400, Kind::Media),
                        dir("old", vec![file("driver.msi", 100, 365, Kind::Apps)]),
                    ],
                ),
                dir(
                    "Projects",
                    vec![file("release.zip", 700, 400, Kind::Archives)],
                ),
            ],
        )
    }

    #[test]
    fn lists_only_old_installers_and_archives_inside_downloads() {
        let root = Path::new("/u");
        let got = forgotten(
            &sample(),
            root,
            &root.join("Downloads"),
            NOW,
            90 * DAY,
            |_| true,
        );
        let names: Vec<_> = got.iter().map(|f| f.name.as_str()).collect();
        // Personal media stays out, a fresh download stays out, and nothing outside Downloads.
        assert_eq!(names, ["distro.iso", "setup.exe", "driver.msi"]);
    }

    #[test]
    fn a_scan_that_does_not_cover_downloads_offers_nothing() {
        let got = forgotten(
            &sample(),
            Path::new("/u/Projects"),
            Path::new("/u/Downloads"),
            NOW,
            0,
            |_| true,
        );
        assert!(got.is_empty());
    }

    #[test]
    fn an_unknown_mtime_never_counts_as_old() {
        let t = dir(
            "u",
            vec![dir(
                "Downloads",
                vec![Node::file("x.iso".into(), 9, 0, Kind::Archives)],
            )],
        );
        let root = Path::new("/u");
        assert!(forgotten(&t, root, &root.join("Downloads"), NOW, DAY, |_| true).is_empty());
    }

    #[test]
    fn protected_paths_are_dropped() {
        let root = Path::new("/u");
        let got = forgotten(&sample(), root, &root.join("Downloads"), NOW, DAY, |p| {
            !p.ends_with("setup.exe")
        });
        assert!(got.iter().all(|f| f.name != "setup.exe"));
    }
}
