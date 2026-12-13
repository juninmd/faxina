//! Walk below the chosen root and one git verdict per checkout found.

use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use rayon::prelude::*;

use super::layout::{linked_worktree_admin, main_git_dir};
use super::state::{read_state, refused, Block};
use super::{Kind, Tick, Worktree};
use crate::guard::Protection;
use crate::scan::{is_link, MAX_DEPTH};

pub(super) const MAX_ITEMS: usize = 500;
/// Each inspection spawns several git processes; a handful at a time keeps the machine responsive.
const INSPECT_THREADS: usize = 4;

/// Generated trees never hold a checkout of their own; walking them only costs time.
const SKIP_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    ".venv",
    "venv",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    ".next",
    ".angular",
    ".parcel-cache",
    ".turbo",
    ".gradle",
    ".dart_tool",
    ".terraform",
    ".stack-work",
    "dist-newstyle",
    ".zig-cache",
    "zig-out",
    // System trees are protected on `C:` by `Protection`; on a secondary volume only the name
    // identifies them, and a worktree below one is never something the user put there.
    "windows",
    "program files",
    "program files (x86)",
    "programdata",
    "system volume information",
    "$recycle.bin",
    "recovery",
    "perflogs",
    "config.msi",
];

/// Linked worktrees and main repositories under `root`, removable-first, then biggest. `root`
/// itself is never listed: the screen only offers folders below the one the user chose to search.
pub fn find(root: &Path, progress: &(dyn Fn(Tick) + Sync)) -> Vec<Worktree> {
    let protection = Protection::new();
    let visited = AtomicU64::new(0);
    let mut paths = walk(root, &protection, 0, false, &visited, progress);
    progress(Tick {
        phase: "walk",
        done: visited.load(Ordering::Relaxed),
        total: 0,
        found: paths.len() as u64,
        current: String::new(),
    });
    let root_canon = fs::canonicalize(root).ok();
    paths.retain(|(p, _)| fs::canonicalize(p).ok() != root_canon);
    paths.sort_unstable();
    paths.dedup();
    let total = paths.len() as u64;
    let done = AtomicU64::new(0);
    let check = |(p, _): &(PathBuf, Kind)| {
        let item = inspect(p);
        progress(Tick {
            phase: "check",
            done: done.fetch_add(1, Ordering::Relaxed) + 1,
            total,
            found: total,
            current: item.path.clone(),
        });
        item
    };
    // A bounded pool: the global one would start a git process per core, times several calls each.
    let mut trees: Vec<Worktree> = match rayon::ThreadPoolBuilder::new()
        .num_threads(INSPECT_THREADS)
        .build()
    {
        Ok(pool) => pool.install(|| paths.par_iter().map(check).collect()),
        Err(_) => paths.iter().map(check).collect(),
    };
    trees.sort_unstable_by(|a, b| {
        a.allowance
            .cmp(&b.allowance)
            .then_with(|| b.size.cmp(&a.size))
            .then_with(|| a.path.cmp(&b.path))
    });
    // The cap keeps the removable-first head of the list, so it must come after the sort.
    trees.truncate(MAX_ITEMS);
    trees
}

fn walk(
    dir: &Path,
    protection: &Protection,
    depth: usize,
    in_repo: bool,
    visited: &AtomicU64,
    progress: &(dyn Fn(Tick) + Sync),
) -> Vec<(PathBuf, Kind)> {
    if depth > MAX_DEPTH {
        return Vec::new();
    }
    let n = visited.fetch_add(1, Ordering::Relaxed) + 1;
    if n.is_multiple_of(200) {
        progress(Tick {
            phase: "walk",
            done: n,
            total: 0,
            found: 0,
            current: dir.to_string_lossy().into_owned(),
        });
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let entries: Vec<fs::DirEntry> = entries.flatten().collect();
    let has_git = entries.iter().any(|e| e.file_name() == OsStr::new(".git"));
    // One checkout is one unit: nested repositories inside it are not separate worktrees here.
    if has_git && linked_worktree_admin(dir).is_some() {
        return vec![(dir.to_path_buf(), Kind::Worktree)];
    }
    let mut found = Vec::new();
    let mut inside = in_repo;
    // A main checkout is listed once; below it only linked worktrees are still collected (a
    // repository nested in another one is that repository's own business).
    if has_git && !in_repo && main_git_dir(dir).is_some() {
        found.push((dir.to_path_buf(), Kind::Repository));
        inside = true;
    }
    let subdirs: Vec<PathBuf> = entries
        .iter()
        .filter_map(|entry| {
            // DirEntry metadata never follows a link; junctions and symlinks are skipped.
            let meta = entry.metadata().ok()?;
            if !meta.is_dir() || is_link(&meta) {
                return None;
            }
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if SKIP_DIRS.contains(&name.as_str()) || protection.is_system(&entry.path()) {
                return None;
            }
            Some(entry.path())
        })
        .collect();
    found.extend(
        subdirs
            .par_iter()
            .flat_map_iter(|sub| walk(sub, protection, depth + 1, inside, visited, progress))
            .collect::<Vec<_>>(),
    );
    found
}

fn inspect(path: &Path) -> Worktree {
    let admin = linked_worktree_admin(path);
    let main = admin.is_none() && main_git_dir(path).is_some();
    let mut state = match (admin.as_deref(), main) {
        (Some(admin), _) => read_state(path, Some(admin)),
        (None, true) => read_state(path, None),
        (None, false) => refused("não é mais um checkout Git".into()),
    };
    // The lock is the one blocker git will not undo on its own; it outranks everything so the
    // reason tells the user exactly what to run.
    if let Some(admin) = admin.as_deref() {
        if admin.join("locked").exists() {
            state.block = Some(Block::Never(
                "worktree travada (use `git worktree unlock`)".to_string(),
            ));
        }
    }
    let allowance = state.allowance();
    let reason = state.block.as_ref().map(|block| block.text().to_string());
    let (size, files) = crate::junk::dir_size(path);
    Worktree {
        path: path.to_string_lossy().into_owned(),
        kind: if main { "repository" } else { "worktree" },
        branch: state.branch,
        head: state.head,
        modified: state.modified,
        size,
        files,
        ignored: state.ignored,
        allowance,
        reason,
        ahead: state.ahead,
        changes: state.changes,
    }
}
