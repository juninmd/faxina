//! The only Tauri surface, one submodule per feature. Shared state and reports live here.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::dupes;
use crate::guard;
use crate::history::Growth;
use crate::model::Node;
use crate::scan::Progress;
use crate::scan_gate::ScanGate;
use crate::view;

pub mod delete;
pub mod dupes_cmd;
pub mod empty_cmd;
pub mod insight_cmd;
pub mod junk_cmd;
pub mod scan_cmd;
pub mod system;
pub mod undo_cmd;
pub mod vdisk_cmd;
pub mod worktrees_cmd;

struct ScanData {
    root: PathBuf,
    tree: Node,
}

impl ScanData {
    /// Takes a removed path off the tree, so no list built from the scan still offers it.
    fn forget(&mut self, removed: &Path) {
        if let Some(segs) = view::relative(&self.root, removed) {
            view::remove(&mut self.tree, &segs);
        }
    }
}

#[derive(Default)]
pub struct AppState {
    scan: Mutex<Option<ScanData>>,
    progress: Arc<Progress>,
    /// One scan at a time: they share `progress` and its cancel flag.
    scan_gate: ScanGate,
    dup_root: Mutex<Option<PathBuf>>,
    /// The groups last shown to the user, so a delete can be checked against them.
    dup_groups: Mutex<Vec<Vec<dupes::Expected>>>,
    dup_cancel: Arc<AtomicBool>,
    /// Bumped by every duplicate search: only the newest one may publish its groups, so the
    /// groups always belong to the root in `dup_root`.
    dup_epoch: AtomicU64,
    empty_root: Mutex<Option<PathBuf>>,
    /// Empty folders last shown: each is re-checked before removal, which is recursive.
    empty_folders: Mutex<HashSet<String>>,
    /// Bumped by every empty-folder search; only the newest may publish its root and folders.
    empty_epoch: AtomicU64,
    /// Root and worktrees last shown, published together so a removal can never pair a new root
    /// with an old list.
    worktree_list: Mutex<Option<(PathBuf, Vec<PathBuf>)>>,
    /// Bumped by every search; an older overlapping search must not overwrite a newer result.
    worktree_epoch: AtomicU64,
    growth: Mutex<Option<Growth>>,
    junk: Mutex<Option<(u64, crate::junk::Snapshot)>>,
    junk_ticket: AtomicU64,
    /// The running cache analysis: Cancel, or a newer analysis, stops it.
    junk_progress: Mutex<Arc<crate::junk::JunkProgress>>,
    /// What the last `delete_paths` to the trash removed, so it can be put back.
    last_trashed: Mutex<Option<crate::undo::Trashed>>,
    /// Virtual disks last shown: only these can be compacted.
    vdisks: Mutex<Vec<String>>,
    /// One compaction at a time: each one shuts WSL down and runs diskpart.
    compacting: AtomicBool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Failure {
    path: String,
    error: String,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteReport {
    freed: u64,
    deleted: Vec<String>,
    failed: Vec<Failure>,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    // A panic inside a scan must not brick the app; the data is still consistent.
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// A folder sent by the webview, or why it cannot be searched.
fn existing_dir(path: &str) -> Result<PathBuf, String> {
    let root = PathBuf::from(path);
    if root.is_dir() {
        Ok(root)
    } else {
        Err("pasta não encontrada".into())
    }
}

/// A search root that later authorises removals, so it must not be an OS or credential tree. The
/// home folder and its known folders are valid roots, as they are for the map: `guard::check` still
/// refuses each of them, and the root itself, as a target.
fn deletion_root(path: &str) -> Result<PathBuf, String> {
    let root = existing_dir(path)?;
    if guard::Protection::new().is_system(&root) {
        return Err("pasta protegida do sistema".into());
    }
    Ok(root)
}

/// The age filter the UI offers in months, bounded, in seconds.
fn months_in_secs(months: u32) -> u64 {
    u64::from(months.clamp(1, 120)) * 30 * 24 * 3600
}

/// Reads the current scan, or gives the empty answer before the first one. `read` also gets the
/// filter that drops OS-owned entries, which are never ours to offer: its lookups are computed
/// once for the whole read.
fn from_scan<T: Default>(
    state: &AppState,
    read: impl FnOnce(&ScanData, &dyn Fn(&Path) -> bool) -> T,
) -> T {
    let scan = lock(&state.scan);
    let Some(data) = scan.as_ref() else {
        return T::default();
    };
    let protection = guard::Protection::new();
    read(data, &|p| !protection.is_protected(p))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_home_folder_can_be_searched_but_credentials_and_the_os_cannot() {
        let home = dirs::home_dir().unwrap();
        // Root's home on Linux sits in a protected tree of its own.
        if !guard::Protection::new().is_system(&home) {
            assert_eq!(deletion_root(&home.to_string_lossy()), Ok(home.clone()));
        }
        let os = if cfg!(windows) { r"C:\Windows" } else { "/usr" };
        assert!(deletion_root(os).is_err());
        assert!(deletion_root("/definitely/missing").is_err());
        // Being a root never makes the folder itself a target.
        assert!(guard::check(&home, std::slice::from_ref(&home)).is_err());
    }
}
