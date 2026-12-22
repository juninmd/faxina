//! Linked git worktrees: search and removal bound to the list last shown.

use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use super::{existing_dir, lock, AppState};
use crate::{guard, worktrees};

/// A worktree search tick tagged with the search the webview started, so a tick still arriving
/// from an earlier search (the walk is not cancelled) cannot overwrite the current progress.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorktreeProgress {
    search: u64,
    #[serde(flatten)]
    tick: worktrees::Tick,
}

/// Linked Git worktrees under `path`. Unlike the duplicate and empty searches, the chosen folder
/// is never a target itself (a worktree is always below it), so a home or volume root can be
/// searched; `guard::check` still refuses anything outside this root at removal time.
#[tauri::command]
pub async fn find_worktrees(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    search: u64,
) -> Result<Vec<worktrees::Worktree>, String> {
    let root = existing_dir(&path)?;
    let mine = state.worktree_epoch.fetch_add(1, Ordering::SeqCst) + 1;
    *lock(&state.worktree_list) = None;
    let store_root = root.clone();
    let found = tauri::async_runtime::spawn_blocking(move || {
        // Ticks are throttled to ~10/s so the webview is not flooded; the last one always passes.
        let last = Mutex::new(std::time::Instant::now());
        worktrees::find(&root, &|tick| {
            let mut at = lock(&last);
            let edge = tick.total > 0 && tick.done == tick.total;
            if edge || at.elapsed() >= std::time::Duration::from_millis(100) {
                *at = std::time::Instant::now();
                let _ = app.emit("worktrees-progress", WorktreeProgress { search, tick });
            }
        })
    })
    .await
    .map_err(|e| e.to_string())?;
    // A search that lost the race keeps its result on screen but never authorises a removal.
    if state.worktree_epoch.load(Ordering::SeqCst) == mine {
        let paths = found.iter().map(|w| PathBuf::from(&w.path)).collect();
        *lock(&state.worktree_list) = Some((store_root, paths));
    }
    Ok(found)
}

/// Root of the listing that contains `raw`, or why the request is refused.
fn shown_root<'a>(
    list: Option<&'a (PathBuf, Vec<PathBuf>)>,
    raw: &str,
) -> Result<&'a PathBuf, String> {
    let (root, paths) = list.ok_or("fora da área analisada")?;
    let path = Path::new(raw);
    paths
        .iter()
        .any(|p| p == path || worktrees::same_path(p, path))
        .then_some(root)
        .ok_or_else(|| "a worktree não está na última lista mostrada".to_string())
}

/// Removes worktrees from the list last shown. Each path must be one of them, and each one is
/// re-checked by git first: a checkout that gained a local edit, a lock or a commit outside the
/// remote stays where it is unless the caller granted exactly that much (`opt_in`). Removal goes
/// to the OS trash; this screen never deletes for good.
#[tauri::command]
pub async fn delete_worktrees(
    state: State<'_, AppState>,
    paths: Vec<String>,
    opt_in: Option<worktrees::OptIn>,
) -> Result<worktrees::Removed, String> {
    let opt_in = opt_in.unwrap_or(worktrees::OptIn::Synced);
    let list = lock(&state.worktree_list).clone();
    let report = tauri::async_runtime::spawn_blocking(move || {
        let mut report = worktrees::Removed::default();
        for raw in paths {
            let outcome = match shown_root(list.as_ref(), &raw) {
                Ok(root) => guard::check(Path::new(&raw), std::slice::from_ref(root))
                    .and_then(|p| worktrees::remove(&p, opt_in)),
                Err(error) => Err(error),
            };
            match outcome {
                Ok(outcome) => {
                    report.freed += outcome.freed;
                    report.warnings.extend(outcome.warnings);
                    report.removed.push(raw);
                }
                Err(error) => report.failed.push(worktrees::Failure { path: raw, error }),
            }
        }
        report
    })
    .await
    .map_err(|e| e.to_string())?;
    // A removed checkout must not stay authorised for a later request, even if something is
    // restored at the same path.
    if let Some((_, listed)) = lock(&state.worktree_list).as_mut() {
        listed.retain(|p| {
            !report
                .removed
                .iter()
                .any(|r| p == Path::new(r) || worktrees::same_path(p, Path::new(r)))
        });
    }
    if let Some(d) = lock(&state.scan).as_mut() {
        report.removed.iter().for_each(|p| d.forget(Path::new(p)));
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn worktree_progress_carries_the_search_it_belongs_to() {
        let tick = worktrees::Tick {
            phase: "walk",
            done: 4,
            total: 0,
            found: 1,
            current: "/a".into(),
        };
        let json = serde_json::to_value(WorktreeProgress { search: 9, tick }).unwrap();
        assert_eq!(json["search"], 9);
        assert_eq!(json["done"], 4);
        assert_eq!(json["current"], "/a");
    }

    #[test]
    fn a_removal_is_bound_to_the_worktrees_last_shown() {
        let tmp = tempfile::tempdir().unwrap();
        let shown = tmp.path().join("shown");
        let hidden = tmp.path().join("hidden");
        std::fs::create_dir_all(&shown).unwrap();
        std::fs::create_dir_all(&hidden).unwrap();
        let list = (tmp.path().to_path_buf(), vec![shown.clone()]);

        assert!(shown_root(Some(&list), shown.to_str().unwrap()).is_ok());
        assert!(shown_root(Some(&list), hidden.to_str().unwrap()).is_err());
        assert!(shown_root(None, shown.to_str().unwrap()).is_err());
    }
}
