//! Duplicate search. The groups last shown bound what `delete_paths` may take.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use super::{lock, AppState};
use crate::dupes::{self, DupGroup, DupProgress};
use crate::guard;

const MAX_DUP_GROUPS: usize = 500;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DupResult {
    pub groups: Vec<DupGroup>,
    pub cancelled: bool,
    pub truncated: bool,
}

#[tauri::command]
pub async fn find_duplicates(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    min_size: u64,
    exclude_names: Option<Vec<String>>,
) -> Result<DupResult, String> {
    let excluded = dupes::ExcludedNames::compile(&exclude_names.unwrap_or_default())?;
    let root = PathBuf::from(&path);
    if !root.is_dir() {
        return Err("pasta não encontrada".into());
    }
    // This root becomes a deletion root, so it must not be a protected folder itself.
    if guard::is_protected(&root) {
        return Err("pasta protegida do sistema".into());
    }
    let mine = state.dup_epoch.fetch_add(1, Ordering::SeqCst) + 1;
    {
        // Nothing from an older search stays deletable while this one runs.
        let mut published = lock(&state.dup_groups);
        published.clear();
        *lock(&state.dup_root) = None;
    }
    let root_shown = root.clone();
    let cancel = state.dup_cancel.clone();
    cancel.store(false, Ordering::Relaxed);
    let (groups, cancelled) = tauri::async_runtime::spawn_blocking(move || {
        let progress = DupProgress::new(&cancel);
        let finished = AtomicBool::new(false);
        // Also runs on unwind, so a panic in the search still stops the progress thread.
        struct Finish<'a>(&'a AtomicBool);
        impl Drop for Finish<'_> {
            fn drop(&mut self) {
                self.0.store(true, Ordering::Relaxed);
            }
        }
        std::thread::scope(|s| {
            s.spawn(|| {
                while !finished.load(Ordering::Relaxed) {
                    let _ = app.emit("dupes-progress", progress.tick());
                    std::thread::sleep(Duration::from_millis(150));
                }
            });
            let _finish = Finish(&finished);
            dupes::find_excluding(&root, min_size, &progress, &excluded)
        })
    })
    .await
    .map_err(|e| e.to_string())?;

    let (groups, truncated) = cap(groups);
    {
        // Checked under the lock a newer search clears, so the two can never interleave.
        let mut published = lock(&state.dup_groups);
        if state.dup_epoch.load(Ordering::SeqCst) == mine {
            *published = dupes::expected_of(&groups);
            *lock(&state.dup_root) = Some(root_shown);
        }
    }

    Ok(DupResult {
        groups,
        cancelled,
        truncated,
    })
}

/// The most wasteful groups only (the search sorts them), so the list stays renderable; `true` when some were left out.
fn cap(mut groups: Vec<DupGroup>) -> (Vec<DupGroup>, bool) {
    let truncated = groups.len() > MAX_DUP_GROUPS;
    groups.truncate(MAX_DUP_GROUPS);
    (groups, truncated)
}

#[tauri::command]
pub fn cancel_duplicates(state: State<'_, AppState>) {
    state.dup_cancel.store(true, Ordering::Relaxed);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn truncated_flag_set_when_exceeding_max_dup_groups() {
        let make_group = |i| DupGroup {
            hash: format!("hash_{i}"),
            size: 100,
            files: vec![],
        };

        let (taken, truncated) = cap((0..501).map(make_group).collect());
        assert_eq!(taken.len(), MAX_DUP_GROUPS);
        assert!(truncated);

        let (small_taken, small_truncated) = cap((0..10).map(make_group).collect());
        assert_eq!(small_taken.len(), 10);
        assert!(!small_truncated);
    }
}
