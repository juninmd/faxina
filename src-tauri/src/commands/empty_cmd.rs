//! Empty folders and dangling links.

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use tauri::State;

use super::{lock, AppState, DeleteReport, Failure};
use crate::empty::{self, EmptyItem};
use crate::{guard, remove};

#[tauri::command]
pub async fn find_empty(
    state: State<'_, AppState>,
    path: String,
) -> Result<Vec<EmptyItem>, String> {
    let root = PathBuf::from(&path);
    if !root.is_dir() {
        return Err("pasta não encontrada".into());
    }
    // This root becomes a deletion root, so it must not be a protected folder itself.
    if guard::is_protected(&root) {
        return Err("pasta protegida do sistema".into());
    }
    let mine = state.empty_epoch.fetch_add(1, Ordering::SeqCst) + 1;
    let root_shown = root.clone();
    let found = tauri::async_runtime::spawn_blocking(move || empty::find(&root))
        .await
        .map_err(|e| e.to_string())?;
    publish_empty(&state, mine, root_shown, &found);
    Ok(found)
}

/// Publishes a search's root and empty folders together. Dropped when a newer search started
/// after `mine`: its list is the one on screen, and removals are re-checked only against it.
fn publish_empty(state: &AppState, mine: u64, root: PathBuf, found: &[EmptyItem]) {
    // Checked under the lock that holds the list, so a newer publish can never interleave.
    let mut folders = lock(&state.empty_folders);
    if state.empty_epoch.load(Ordering::SeqCst) == mine {
        *lock(&state.empty_root) = Some(root);
        *folders = found
            .iter()
            .filter(|i| i.kind == empty::EmptyKind::Folder)
            .map(|i| i.path.clone())
            .collect();
    }
}

/// Removes dangling links found by `find_empty`. `delete_paths` refuses every link on purpose;
/// here each one is re-checked (inside the searched root, still a link, still dangling) and only
/// the link itself is removed, never what it points to.
#[tauri::command]
pub async fn delete_broken_links(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<DeleteReport, String> {
    let root = lock(&state.empty_root).clone();
    tauri::async_runtime::spawn_blocking(move || remove_links(root.as_deref(), paths))
        .await
        .map_err(|e| e.to_string())
}

fn remove_links(root: Option<&Path>, paths: Vec<String>) -> DeleteReport {
    let mut report = DeleteReport::default();
    for raw in paths {
        let p = Path::new(&raw);
        let outcome = match root {
            Some(r) if p.is_absolute() => guard::check_dangling_link(p, r)
                .and_then(|()| remove::remove_link(p).map_err(|e| e.to_string())),
            _ => Err("fora da área analisada".into()),
        };
        match outcome {
            Ok(()) => report.deleted.push(raw),
            Err(error) => report.failed.push(Failure { path: raw, error }),
        }
    }
    report
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn older_empty_search_cannot_overwrite_a_newer_result() {
        let state = AppState::default();
        let folder = |p: &str| EmptyItem {
            path: p.into(),
            kind: empty::EmptyKind::Folder,
        };
        let older = state.empty_epoch.fetch_add(1, Ordering::SeqCst) + 1;
        let newer = state.empty_epoch.fetch_add(1, Ordering::SeqCst) + 1;
        // The newer search finishes first, the older one last.
        publish_empty(&state, newer, "/new".into(), &[folder("/new/a")]);
        publish_empty(&state, older, "/old".into(), &[folder("/old/b")]);
        assert_eq!(lock(&state.empty_root).as_deref(), Some(Path::new("/new")));
        assert!(lock(&state.empty_folders).contains("/new/a"));
        assert!(!lock(&state.empty_folders).contains("/old/b"));
    }

    #[test]
    fn delete_broken_links_removes_dangling_only() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().to_path_buf();
        let target = root.join("target.txt");
        std::fs::write(&target, "real").unwrap();

        let link_valid = root.join("link_valid");
        let link_dangling = root.join("link_dangling");

        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&target, &link_valid).unwrap();
            std::os::unix::fs::symlink(root.join("nonexistent.txt"), &link_dangling).unwrap();
        }

        #[cfg(windows)]
        {
            std::os::windows::fs::symlink_file(&target, &link_valid).unwrap();
            std::os::windows::fs::symlink_file(root.join("nonexistent.txt"), &link_dangling)
                .unwrap();
        }

        let paths = vec![
            link_valid.to_string_lossy().to_string(),
            link_dangling.to_string_lossy().to_string(),
            root.join("target.txt").to_string_lossy().to_string(),
        ];
        let report = remove_links(Some(&root), paths);

        // link_dangling should be deleted, link_valid and target.txt should fail
        assert_eq!(report.deleted.len(), 1);
        assert_eq!(report.failed.len(), 2);
        assert!(!link_dangling.exists());
        assert!(target.exists());
    }
}
