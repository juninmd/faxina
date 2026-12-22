use std::cmp::{Ordering, Reverse};
use std::collections::BinaryHeap;
use std::path::{Component, Path, PathBuf};

use crate::model::{BigFile, Kind, Node, Suggestion, ViewNode};
use crate::scan::{bucket_name, SMALL_FILE};
use crate::tree;

const MAX_CHILDREN: usize = 60;
const SUGGEST_MIN: u64 = 50 * 1024 * 1024;
const STALE_BIG_FILE: u64 = 500 * 1024 * 1024;
const STALE_SECS: u64 = 180 * 24 * 3600;

/// Path segments of `target` relative to `root`, or None when it lies outside the scan.
pub fn relative(root: &Path, target: &Path) -> Option<Vec<String>> {
    let rest = target.strip_prefix(root).ok()?;
    rest.components()
        .map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect()
}

pub fn find<'a>(tree: &'a Node, segments: &[String]) -> Option<&'a Node> {
    segments.iter().try_fold(tree, |node, seg| node.child(seg))
}

/// Prunes the tree for the UI: bounded depth and child count, tiny nodes dropped.
pub fn build(node: &Node, path: PathBuf, depth: u8, min_size: u64) -> ViewNode {
    let children = if depth == 0 || !node.is_dir {
        Vec::new()
    } else {
        node.children
            .iter()
            .filter(|c| c.size >= min_size && c.size > 0)
            .take(MAX_CHILDREN)
            .map(|c| build(c, path.join(&c.name), depth - 1, min_size))
            .collect()
    };
    ViewNode {
        name: node.name.clone(),
        path: path.to_string_lossy().into_owned(),
        size: node.size,
        files: node.files,
        modified: node.modified,
        kind: node.kind,
        is_dir: node.is_dir,
        grouped: node.grouped,
        reclaimable: node.reclaimable && !node.grouped,
        children,
    }
}

pub fn suggestions(tree: &Node, root: &Path, now: u64, limit: usize) -> Vec<Suggestion> {
    let mut out = Vec::new();
    tree::walk(tree, root, |node, trail| {
        if !trail.is_root() {
            if node.size < SUGGEST_MIN {
                return false;
            }
            if let Some(reason) = reason_for(node, now) {
                out.push(suggestion(node, trail.path(), node.name.clone(), reason));
                return false;
            }
        }
        true
    });
    out.sort_unstable_by_key(|n| Reverse(n.size));
    out.truncate(limit);
    out
}

fn suggestion(node: &Node, path: PathBuf, name: String, reason: String) -> Suggestion {
    Suggestion {
        path: path.to_string_lossy().into_owned(),
        name,
        size: node.size,
        kind: node.kind,
        reason,
    }
}

/// Reclaimable build folders (`node_modules`, `target`, `.venv`, `.next`, ...) of projects that
/// have not been touched for `min_secs`, biggest first. A folder's own mtime only says when it was
/// generated, so the age comes from its siblings (the project's sources), ignoring other
/// reclaimable folders. Caches are left to the suggestions: only project output counts here.
pub fn stale_deps(
    tree: &Node,
    root: &Path,
    now: u64,
    min_secs: u64,
    limit: usize,
) -> Vec<Suggestion> {
    let mut out = Vec::new();
    tree::walk(tree, root, |node, trail| {
        if !trail.is_root() && (!node.is_dir || node.reclaimable || node.size < SUGGEST_MIN) {
            return false;
        }
        push_idle_builds(node, trail, now, min_secs, &mut out);
        true
    });
    out.sort_unstable_by_key(|n| Reverse(n.size));
    out.truncate(limit);
    out
}

/// Newest mtime among the sources under `node`, skipping reclaimable subtrees. A directory's
/// `modified` is rolled up from every descendant, so it would let a nested install look fresh.
fn source_modified(node: &Node) -> u64 {
    node.children
        .iter()
        .filter(|c| !c.reclaimable)
        .map(|c| {
            // A folder without listed children (empty, or cut by the scan) keeps its own mtime.
            if c.is_dir && !c.children.is_empty() {
                source_modified(c)
            } else {
                c.modified
            }
        })
        .max()
        .unwrap_or(0)
}

/// The build folders directly inside `project`, when its sources have been idle for `min_secs`.
fn push_idle_builds(
    project: &Node,
    trail: &tree::Trail,
    now: u64,
    min_secs: u64,
    out: &mut Vec<Suggestion>,
) {
    let modified = source_modified(project);
    let idle = now.saturating_sub(modified);
    // No siblings with a known mtime: nothing proves the project is idle.
    if modified == 0 || idle < min_secs {
        return;
    }
    let months = idle / (30 * 24 * 3600);
    let unit = if months == 1 { "mês" } else { "meses" };
    for c in &project.children {
        let build = c.is_dir && !c.grouped && c.reclaimable && c.kind == Kind::Build;
        if build && c.size >= SUGGEST_MIN {
            out.push(suggestion(
                c,
                trail.path().join(&c.name),
                format!("{}/{}", project.name, c.name),
                format!("projeto parado há {months} {unit}"),
            ));
        }
    }
}

fn reason_for(node: &Node, now: u64) -> Option<String> {
    if node.size < SUGGEST_MIN {
        return None;
    }
    if node.is_dir && node.reclaimable {
        let why = match node.name.to_lowercase().as_str() {
            "node_modules" => "dependências reinstaláveis",
            "target" | "dist" | "build" | "out" | "obj" | "bin" => "saída de build",
            ".next" | ".nuxt" | ".turbo" | ".svelte-kit" | ".angular" => "cache de framework",
            _ if node.kind == Kind::Build => "artefato de build",
            _ => "cache regenerável",
        };
        return Some(why.into());
    }
    if !node.is_dir
        && node.size >= STALE_BIG_FILE
        && node.modified > 0
        && now.saturating_sub(node.modified) > STALE_SECS
    {
        let months = now.saturating_sub(node.modified) / (30 * 24 * 3600);
        return Some(format!("arquivo grande parado há {months} meses"));
    }
    None
}

/// Biggest individually tracked files, largest first. Folded "small files" buckets are synthetic
/// and not addressable, so they never appear here. Files rejected by `keep` (OS-owned ones) are
/// dropped before the cut, or a whole-drive scan could spend its whole limit on them.
pub fn biggest_files(
    tree: &Node,
    root: &Path,
    limit: usize,
    keep: impl Fn(&Path) -> bool,
) -> Vec<BigFile> {
    if limit == 0 {
        return Vec::new();
    }
    // Bounded min-heap via Reverse: memory stays O(limit) even on a multi-million-file scan, and
    // the scan mutex is not held while an unbounded vector is built and sorted.
    let mut top: BinaryHeap<Reverse<Found>> = BinaryHeap::with_capacity(limit + 1);
    tree::walk(tree, root, |node, trail| {
        // A folder's size bounds every file below it: one that cannot beat the cut is skipped.
        if top.len() >= limit && node.size < top.peek().map_or(0, |r| r.0.size) {
            return false;
        }
        if node.is_dir {
            return true;
        }
        let path = trail.path();
        if keep(&path) {
            top.push(Reverse(Found {
                size: node.size,
                file: BigFile::of(node, &path),
            }));
            if top.len() > limit {
                top.pop();
            }
        }
        false
    });
    // `into_sorted_vec` is ascending for the heap order, and `Reverse` flips it: largest first.
    top.into_sorted_vec()
        .into_iter()
        .map(|r| r.0.file)
        .collect()
}

struct Found {
    size: u64,
    file: BigFile,
}

impl PartialEq for Found {
    fn eq(&self, other: &Self) -> bool {
        self.size == other.size && self.file.path == other.file.path
    }
}
impl Eq for Found {}
impl PartialOrd for Found {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Found {
    fn cmp(&self, other: &Self) -> Ordering {
        // Larger size wins; equal sizes break ties by path ascending (smallest path first).
        self.size
            .cmp(&other.size)
            .then_with(|| other.file.path.cmp(&self.file.path))
    }
}

/// Drops the node at `segments` and subtracts its weight from every ancestor.
pub fn remove(tree: &mut Node, segments: &[String]) -> Option<(u64, u64)> {
    let (first, rest) = segments.split_first()?;
    let idx = tree
        .children
        .iter()
        .position(|c| &c.name == first && !c.grouped)?;
    let removed = if rest.is_empty() {
        let n = tree.children.remove(idx);
        (n.size, n.files)
    } else {
        remove(&mut tree.children[idx], rest)?
    };
    tree.size = tree.size.saturating_sub(removed.0);
    tree.files = tree.files.saturating_sub(removed.1);
    Some(removed)
}

/// Brings `location` (a folder inside the scanned `root`) in line with the disk after a cleanup that
/// took part of it, and the totals above it too. Only drops what is gone: nothing new is read in.
pub fn resync(tree: &mut Node, root: &Path, location: &Path) {
    if let Some(segments) = relative(root, location) {
        resync_at(tree, root, &segments);
    }
}

fn resync_at(node: &mut Node, path: &Path, segments: &[String]) {
    match segments.split_first() {
        None => drop_missing(node, path),
        Some((first, rest)) => {
            let found = |c: &&mut Node| &c.name == first && !c.grouped;
            if let Some(child) = node.children.iter_mut().find(found) {
                resync_at(child, &path.join(first), rest);
            }
            retally(node);
        }
    }
}

fn drop_missing(node: &mut Node, dir: &Path) {
    node.children.retain_mut(|c| {
        if c.grouped {
            let (size, files) = small_files(dir);
            c.size = c.size.min(size);
            if files < c.files {
                c.files = files;
                c.name = bucket_name(files);
            }
            return c.files > 0;
        }
        let path = dir.join(&c.name);
        let gone = std::fs::symlink_metadata(&path)
            .is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound);
        if !gone && c.is_dir {
            drop_missing(c, &path);
        }
        !gone
    });
    retally(node);
}

/// Bytes and count of the files the scan folds into one bucket per folder.
fn small_files(dir: &Path) -> (u64, u64) {
    std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.metadata().ok())
        .filter(|m| m.is_file() && m.len() < SMALL_FILE)
        .fold((0, 0), |(size, files), m| (size + m.len(), files + 1))
}

fn retally(node: &mut Node) {
    node.size = node.children.iter().map(|c| c.size).sum();
    node.files = node.children.iter().map(|c| c.files).sum();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str, kind: Kind, children: Vec<Node>) -> Node {
        let size = children.iter().map(|c| c.size).sum();
        let files = children.iter().map(|c| c.files).sum();
        Node {
            name: name.into(),
            size,
            files,
            modified: 0,
            kind,
            is_dir: true,
            grouped: false,
            reclaimable: kind.reclaimable(),
            children,
        }
    }

    fn sample() -> Node {
        let nm = dir(
            "node_modules",
            Kind::Build,
            vec![Node::file("big.bin".into(), 80 << 20, 0, Kind::Build)],
        );
        let web = dir(
            "web",
            Kind::Other,
            vec![nm, Node::file("a.ts".into(), 1 << 20, 0, Kind::Code)],
        );
        dir("/root", Kind::Other, vec![web])
    }

    #[test]
    fn remove_updates_ancestors() {
        let mut t = sample();
        let before = t.size;
        let (freed, files) = remove(&mut t, &["web".into(), "node_modules".into()]).unwrap();
        assert_eq!(freed, 80 << 20);
        assert_eq!(files, 1);
        assert_eq!(t.size, before - freed);
        assert_eq!(t.children[0].size, 1 << 20);
        assert!(remove(&mut t, &["web".into(), "nope".into()]).is_none());
    }

    #[test]
    fn resync_drops_what_a_cache_cleanup_took_and_keeps_the_rest() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let cache = root.join("app/.next");
        let big = SMALL_FILE as usize;
        std::fs::create_dir_all(cache.join("webpack")).unwrap();
        std::fs::write(cache.join("webpack/client.pack"), vec![0u8; big]).unwrap();
        std::fs::write(cache.join("locked.bin"), vec![0u8; big]).unwrap();
        std::fs::write(cache.join("a.txt"), "aaa").unwrap();
        std::fs::write(cache.join("b.txt"), "bb").unwrap();
        std::fs::write(root.join("app/video.mp4"), vec![0u8; big]).unwrap();
        let mut tree = crate::scan::scan(root, &crate::scan::Progress::default());

        std::fs::remove_dir_all(cache.join("webpack")).unwrap();
        std::fs::remove_file(cache.join("a.txt")).unwrap();
        resync(&mut tree, root, &cache);

        let left = biggest_files(&tree, root, 10, |_| true);
        let mut names: Vec<_> = left.iter().map(|f| f.name.as_str()).collect();
        names.sort_unstable();
        assert_eq!(names, ["locked.bin", "video.mp4"]);
        assert_eq!((tree.size, tree.files), (2 * SMALL_FILE + 2, 3));

        // A location outside the map, or gone as a whole, changes only what it covers.
        resync(&mut tree, root, Path::new("/elsewhere/cache"));
        assert_eq!(tree.files, 3);
        std::fs::remove_dir_all(&cache).unwrap();
        resync(&mut tree, root, &cache);
        assert_eq!((tree.size, tree.files), (SMALL_FILE, 1));
    }

    #[test]
    fn suggestions_stop_at_reclaimable_root() {
        let t = sample();
        let s = suggestions(&t, Path::new("/root"), 0, 10);
        assert_eq!(s.len(), 1);
        assert_eq!(s[0].name, "node_modules");
        assert_eq!(s[0].reason, "dependências reinstaláveis");
    }

    #[test]
    fn stale_deps_use_project_sources_age_not_install_time() {
        const DAY: u64 = 24 * 3600;
        let now = 1000 * DAY;
        let project = |name: &str, src_age_days: u64, nm_age_days: u64| {
            let mut nm = dir(
                "node_modules",
                Kind::Build,
                vec![Node::file("big.bin".into(), 80 << 20, 0, Kind::Build)],
            );
            nm.modified = now - nm_age_days * DAY;
            let src = Node::file("a.ts".into(), 1 << 20, now - src_age_days * DAY, Kind::Code);
            dir(name, Kind::Other, vec![nm, src])
        };
        // "old" installed yesterday but nobody touched the sources for a year.
        let root = dir(
            "/root",
            Kind::Other,
            vec![project("old", 400, 1), project("fresh", 5, 5)],
        );

        let s = stale_deps(&root, Path::new("/root"), now, 180 * DAY, 10);
        assert_eq!(s.len(), 1);
        assert_eq!(s[0].name, "old/node_modules");
        assert_eq!(s[0].reason, "projeto parado há 13 meses");
        assert!(Path::new(&s[0].path).ends_with("old/node_modules"));

        let one = dir("/root", Kind::Other, vec![project("recent", 35, 1)]);
        let s1 = stale_deps(&one, Path::new("/root"), now, 30 * DAY, 10);
        assert_eq!(s1[0].reason, "projeto parado há 1 mês");
    }

    #[test]
    fn stale_projects_list_every_build_folder_but_not_caches() {
        const DAY: u64 = 24 * 3600;
        let now = 1000 * DAY;
        let big = |kind| vec![Node::file("big.bin".into(), 80 << 20, 0, kind)];
        let src = Node::file("main.rs".into(), 1 << 20, now - 400 * DAY, Kind::Code);
        let project = dir(
            "old",
            Kind::Other,
            vec![
                dir("target", Kind::Build, big(Kind::Build)),
                dir(".venv", Kind::Build, big(Kind::Build)),
                dir(".cache", Kind::Cache, big(Kind::Cache)),
                src,
            ],
        );
        let root = dir("/root", Kind::Other, vec![project]);

        let s = stale_deps(&root, Path::new("/root"), now, 180 * DAY, 10);
        let mut names: Vec<_> = s.iter().map(|x| x.name.as_str()).collect();
        names.sort_unstable();
        assert_eq!(names, ["old/.venv", "old/target"]);
    }

    #[test]
    fn a_fresh_nested_install_does_not_hide_a_stale_root_build_folder() {
        const DAY: u64 = 24 * 3600;
        let now = 1000 * DAY;
        let (old, fresh) = (now - 400 * DAY, now - DAY);
        let build = |mtime| {
            let mut b = dir(
                "node_modules",
                Kind::Build,
                vec![Node::file("big.bin".into(), 80 << 20, 0, Kind::Build)],
            );
            b.modified = mtime;
            b
        };
        // Directory mtimes are rolled up from every descendant, so `packages` looks fresh.
        let mut packages = dir(
            "packages",
            Kind::Other,
            vec![dir(
                "a",
                Kind::Other,
                vec![
                    build(fresh),
                    Node::file("index.ts".into(), 1 << 20, old, Kind::Code),
                ],
            )],
        );
        packages.modified = fresh;
        let src = dir(
            "src",
            Kind::Other,
            vec![Node::file("main.ts".into(), 1 << 20, old, Kind::Code)],
        );
        let proj = dir("proj", Kind::Other, vec![src, build(old), packages]);
        let root = dir("/root", Kind::Other, vec![proj]);

        let s = stale_deps(&root, Path::new("/root"), now, 180 * DAY, 10);
        let mut names: Vec<_> = s.iter().map(|x| x.name.as_str()).collect();
        names.sort_unstable();
        assert_eq!(names, ["a/node_modules", "proj/node_modules"]);
    }

    #[test]
    fn folder_colored_as_build_is_never_suggested_whole() {
        // "Projetos" is mostly target/, so it is painted Build, but it holds source code.
        let target = dir(
            "target",
            Kind::Build,
            vec![Node::file("big".into(), 900 << 20, 0, Kind::Build)],
        );
        let src = Node::file("main.rs".into(), 1 << 20, 0, Kind::Code);
        let mut projetos = dir("Projetos", Kind::Other, vec![target, src]);
        projetos.kind = Kind::Build;
        let root = dir("/root", Kind::Other, vec![projetos]);

        let s = suggestions(&root, Path::new("/root"), 0, 10);
        assert_eq!(
            s.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(),
            ["target"]
        );
        let v = build(&root, PathBuf::from("/root"), 2, 0);
        assert!(!v.children[0].reclaimable);
    }

    #[test]
    fn relative_rejects_outside_paths() {
        let root = Path::new("/home/u");
        assert_eq!(
            relative(root, Path::new("/home/u/a/b")),
            Some(vec!["a".into(), "b".into()])
        );
        assert_eq!(relative(root, Path::new("/etc")), None);
    }

    #[test]
    fn biggest_files_skips_grouped_buckets_and_sorts_by_size() {
        let mut t = sample();
        t.children
            .push(Node::file("huge.iso".into(), 900 << 20, 0, Kind::Archives));
        let mut grouped = Node::file("3 arquivos pequenos".into(), 300 << 20, 0, Kind::Other);
        grouped.grouped = true;
        t.children.push(grouped);

        let found = biggest_files(&t, Path::new("/root"), 10, |_| true);
        assert_eq!(
            found.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(),
            ["huge.iso", "big.bin", "a.ts"],
            "the grouped bucket is not addressable and never shows up"
        );
        assert_eq!(
            found[0].path,
            Path::new("/root").join("huge.iso").to_string_lossy()
        );
        assert_eq!(biggest_files(&t, Path::new("/root"), 1, |_| true).len(), 1);
        assert!(biggest_files(&t, Path::new("/root"), 0, |_| true).is_empty());
    }

    #[test]
    fn biggest_files_filters_before_the_cut() {
        // Regression: filtering after `truncate` emptied the list when the biggest entries were
        // OS-owned (a whole-drive scan), because the limit was spent on paths then discarded.
        let mut t = sample();
        t.children
            .push(Node::file("pagefile.sys".into(), 900 << 20, 0, Kind::Other));
        t.children
            .push(Node::file("movie.mkv".into(), 700 << 20, 0, Kind::Media));

        let found = biggest_files(&t, Path::new("/root"), 2, |p| !p.ends_with("pagefile.sys"));
        assert_eq!(
            found.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(),
            ["movie.mkv", "big.bin"]
        );
    }

    #[test]
    fn biggest_files_still_visits_a_folder_as_big_as_the_cut() {
        let root = dir(
            "/root",
            Kind::Other,
            vec![
                dir(
                    "z",
                    Kind::Other,
                    vec![Node::file("z.bin".into(), 100, 0, Kind::Other)],
                ),
                dir(
                    "a",
                    Kind::Other,
                    vec![Node::file("a.bin".into(), 100, 0, Kind::Other)],
                ),
            ],
        );
        let top = biggest_files(&root, Path::new("/root"), 1, |_| true);
        assert_eq!(top[0].name, "a.bin");
    }

    #[test]
    fn biggest_files_breaks_size_ties_by_path_order() {
        let root = dir(
            "/root",
            Kind::Other,
            vec![
                Node::file("z.bin".into(), 100, 0, Kind::Other),
                Node::file("a.bin".into(), 100, 0, Kind::Other),
                Node::file("m.bin".into(), 100, 0, Kind::Other),
            ],
        );
        let top2 = biggest_files(&root, Path::new("/root"), 2, |_| true);
        assert_eq!(
            top2.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(),
            ["a.bin", "m.bin"]
        );
    }

    #[test]
    fn build_respects_depth() {
        let v = build(&sample(), PathBuf::from("/root"), 1, 0);
        assert_eq!(v.children.len(), 1);
        assert!(v.children[0].children.is_empty());
    }
}
