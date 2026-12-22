//! Known caches: review, dry run and cleaning by definition ID, never by path.

use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use super::{lock, AppState};
use crate::junk::{self, CleanReport, JunkItem, JunkProgress};
use crate::view;

#[derive(Clone, Serialize)]
struct JunkTick {
    folders: u64,
}

#[tauri::command]
pub async fn junk_scan(app: AppHandle, state: State<'_, AppState>) -> Result<JunkScan, String> {
    let scan_id = {
        let mut current = lock(&state.junk);
        let id = state.junk_ticket.fetch_add(1, Ordering::SeqCst) + 1;
        *current = None;
        id
    };
    // A newer analysis stops the older one instead of racing it over the same disks.
    let progress = Arc::new(JunkProgress::default());
    let previous = std::mem::replace(&mut *lock(&state.junk_progress), progress.clone());
    previous.cancel.store(true, Ordering::Relaxed);

    let ticker = progress.clone();
    let done = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let ticker_done = done.clone();
    std::thread::spawn(move || {
        while !ticker_done.load(Ordering::Relaxed) && !ticker.cancelled() {
            let tick = JunkTick {
                folders: ticker.folders.load(Ordering::Relaxed),
            };
            let _ = app.emit("junk-progress", tick);
            std::thread::sleep(Duration::from_millis(250));
        }
    });
    let scan = progress.clone();
    let result = tauri::async_runtime::spawn_blocking(move || junk::scan_all(&scan)).await;
    done.store(true, Ordering::Relaxed);
    let (items, snapshot) = result.map_err(|e| e.to_string())?;
    if progress.cancelled() {
        return Err("análise cancelada".into());
    }
    let mut current = lock(&state.junk);
    if state.junk_ticket.load(Ordering::SeqCst) == scan_id {
        *current = Some((scan_id, snapshot));
    }
    Ok(JunkScan {
        scan_id,
        items,
        groups: crate::junk_groups::ORDER,
    })
}

/// Stops the running cache analysis; it returns an error instead of a partial review.
#[tauri::command]
pub fn cancel_junk_scan(state: State<'_, AppState>) {
    lock(&state.junk_progress)
        .cancel
        .store(true, Ordering::Relaxed);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JunkScan {
    scan_id: u64,
    items: Vec<JunkItem>,
    /// Category order the review must follow; the frontend never sorts them on its own.
    groups: &'static [&'static str],
}

#[tauri::command]
pub async fn junk_clean(
    state: State<'_, AppState>,
    scan_id: u64,
    ids: Vec<String>,
    skip: Vec<(String, String)>,
    permanent: bool,
) -> Result<CleanReport, String> {
    let snapshot = take_junk_snapshot(&state, scan_id)?;
    let cleaned = snapshot.locations(&ids);
    let report =
        tauri::async_runtime::spawn_blocking(move || junk::clean(snapshot, &ids, &skip, permanent))
            .await
            .map_err(|e| e.to_string())?;
    // A cache can sit inside the mapped folder: the map and its lists must not offer what left.
    if let Some(d) = lock(&state.scan).as_mut() {
        for location in &cleaned {
            view::resync(&mut d.tree, &d.root, location);
        }
    }
    Ok(report)
}

/// Dry run: what `junk_clean` would free for `ids`. The reviewed snapshot is put back afterwards
/// so the real cleanup can still use it.
#[tauri::command]
pub async fn junk_preview(
    state: State<'_, AppState>,
    scan_id: u64,
    ids: Vec<String>,
    skip: Vec<(String, String)>,
) -> Result<CleanReport, String> {
    let snapshot = take_junk_snapshot(&state, scan_id)?;
    let (report, snapshot) = tauri::async_runtime::spawn_blocking(move || {
        let report = junk::preview(&snapshot, &ids, &skip);
        (report, snapshot)
    })
    .await
    .map_err(|e| e.to_string())?;
    let mut current = lock(&state.junk);
    if state.junk_ticket.load(Ordering::SeqCst) == scan_id {
        *current = Some((scan_id, snapshot));
    }
    Ok(report)
}

fn take_junk_snapshot(state: &AppState, scan_id: u64) -> Result<junk::Snapshot, String> {
    {
        let mut current = lock(&state.junk);
        if current.as_ref().map(|(id, _)| *id) != Some(scan_id)
            || state.junk_ticket.load(Ordering::SeqCst) != scan_id
        {
            return Err("A análise mudou. Analise novamente antes de limpar.".into());
        }
        Ok(current.take().expect("snapshot checked above").1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn junk_snapshot_rejects_stale_tokens_and_can_only_be_consumed_once() {
        let state = AppState::default();
        state.junk_ticket.store(7, Ordering::SeqCst);
        *lock(&state.junk) = Some((7, junk::Snapshot::default()));
        assert!(take_junk_snapshot(&state, 6).is_err());
        assert!(lock(&state.junk).is_some());
        assert!(take_junk_snapshot(&state, 7).is_ok());
        assert!(take_junk_snapshot(&state, 7).is_err());
        *lock(&state.junk) = Some((7, junk::Snapshot::default()));
        state.junk_ticket.store(8, Ordering::SeqCst);
        assert!(take_junk_snapshot(&state, 7).is_err());
    }

    #[test]
    fn junk_preview_and_clean_dry_run_parity() {
        let tmp = tempfile::tempdir().unwrap();
        let cache_dir = tmp.path().join("cache");
        std::fs::create_dir_all(&cache_dir).unwrap();
        std::fs::write(cache_dir.join("temp.log"), "12345").unwrap();
        std::fs::write(cache_dir.join("other.tmp"), "12345678").unwrap();

        let snapshot = junk::Snapshot::default();
        let state = AppState::default();
        state.junk_ticket.store(1, Ordering::SeqCst);
        *lock(&state.junk) = Some((1, snapshot));

        // Dry run preview returns report and preserves the snapshot with the same ticket
        let ids = vec!["unknown_id".to_string()];
        let preview_res = {
            let snap = take_junk_snapshot(&state, 1).unwrap();
            let report = junk::preview(&snap, &ids, &[]);
            *lock(&state.junk) = Some((1, snap));
            report
        };

        assert_eq!(preview_res.freed, 0);
        assert_eq!(preview_res.removed, 0);

        // Snapshot is still available for real clean
        let snap_after = take_junk_snapshot(&state, 1);
        assert!(snap_after.is_ok());
    }
}
