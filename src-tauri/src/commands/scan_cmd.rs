//! Scan of a folder and everything computed from it: map, suggestions, growth, search, export.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use super::{lock, now, AppState, ScanData};
use crate::export::{self, Format};
use crate::history::{self, Growth};
use crate::model::{BigFile, Suggestion, ViewNode};
use crate::query::{self, Hit, Query};
use crate::{guard, scan, view};

#[derive(Clone, Serialize)]
struct ScanTick {
    files: u64,
    bytes: u64,
}

fn view_of(data: &ScanData, path: &Path, depth: u8) -> Result<ViewNode, String> {
    let segs = view::relative(&data.root, path).ok_or("fora da área analisada")?;
    let node = view::find(&data.tree, &segs).ok_or("pasta não encontrada")?;
    Ok(view::build(
        node,
        path.to_path_buf(),
        depth.min(8),
        node.size / 3000,
    ))
}

/// Error `start_scan` returns while another scan runs; mirrored by `SCAN_BUSY` in `scanCancel.ts`.
const SCAN_BUSY: &str = "já existe uma análise em andamento";

/// Sets the flag when dropped.
struct StopOnDrop(Arc<AtomicBool>);

impl Drop for StopOnDrop {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
pub async fn start_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    depth: u8,
) -> Result<ViewNode, String> {
    let root = PathBuf::from(&path);
    if !root.is_dir() {
        return Err("pasta não encontrada".into());
    }
    let _slot = state.scan_gate.try_enter().ok_or(SCAN_BUSY)?;
    // A scan of another root must not let the previous root keep authorising removals.
    {
        let mut scan = lock(&state.scan);
        if scan.as_ref().is_some_and(|d| d.root != root) {
            *scan = None;
        }
    }
    let progress = state.progress.clone();
    progress.files.store(0, Ordering::Relaxed);
    progress.bytes.store(0, Ordering::Relaxed);
    progress.cancel.store(false, Ordering::Relaxed);

    let done = Arc::new(AtomicBool::new(false));
    // Stops the ticker on every exit, early returns and unwinding included.
    let _ticker = StopOnDrop(done.clone());
    let (ticker_done, ticker_progress) = (done.clone(), progress.clone());
    std::thread::spawn(move || {
        while !ticker_done.load(Ordering::Relaxed) {
            let tick = ScanTick {
                files: ticker_progress.files.load(Ordering::Relaxed),
                bytes: ticker_progress.bytes.load(Ordering::Relaxed),
            };
            let _ = app.emit("scan-progress", tick);
            std::thread::sleep(Duration::from_millis(120));
        }
    });

    let scan_root = root.clone();
    let tree = tauri::async_runtime::spawn_blocking(move || scan::scan(&scan_root, &progress))
        .await
        .map_err(|e| e.to_string());
    done.store(true, Ordering::Relaxed);
    let tree = tree?;
    if state.progress.cancel.load(Ordering::Relaxed) {
        return Err("análise cancelada".into());
    }

    let data = ScanData {
        root: root.clone(),
        tree,
    };
    let v = view_of(&data, &root, depth)?;
    let snap = history::snapshot(&data.tree, &root, now());
    let growth = tauri::async_runtime::spawn_blocking(move || {
        let mut store = history::load()?;
        let growth = history::record(&mut store, snap);
        history::save(&store);
        growth
    })
    .await
    .map_err(|e| e.to_string())?;
    *lock(&state.growth) = growth;
    *lock(&state.scan) = Some(data);
    Ok(v)
}

#[tauri::command]
pub fn cancel_scan(state: State<'_, AppState>) {
    state.progress.cancel.store(true, Ordering::Relaxed);
}

// Commands that walk the scan tree are `async`: a plain sync command runs on the main thread
// and froze the window for a whole-drive walk.
#[tauri::command(async)]
pub fn get_view(state: State<'_, AppState>, path: String, depth: u8) -> Result<ViewNode, String> {
    let guard = lock(&state.scan);
    let data = guard.as_ref().ok_or("nenhuma análise")?;
    view_of(data, Path::new(&path), depth)
}

#[tauri::command(async)]
pub fn get_suggestions(state: State<'_, AppState>) -> Vec<Suggestion> {
    lock(&state.scan).as_ref().map_or_else(Vec::new, |d| {
        let mut s = view::suggestions(&d.tree, &d.root, now(), 24);
        // A stale hiberfil.sys is huge and old, and still never ours to offer.
        s.retain(|x| !guard::is_protected(Path::new(&x.path)));
        s.truncate(12);
        s
    })
}

/// `node_modules` of projects untouched for `months`, biggest first. Empty until a scan has run.
#[tauri::command(async)]
pub fn get_stale_deps(state: State<'_, AppState>, months: u32) -> Vec<Suggestion> {
    let min_secs = u64::from(months.clamp(1, 120)) * 30 * 24 * 3600;
    lock(&state.scan).as_ref().map_or_else(Vec::new, |d| {
        let mut s = view::stale_deps(&d.tree, &d.root, now(), min_secs, 50);
        s.retain(|x| !guard::is_protected(Path::new(&x.path)));
        s
    })
}

/// What grew since the previous scan of the same folder. `None` on the first scan of a folder.
#[tauri::command]
pub fn get_growth(state: State<'_, AppState>) -> Option<Growth> {
    lock(&state.growth).clone()
}

/// Biggest files of the current scan, largest first. Empty until a scan has run.
#[tauri::command(async)]
pub fn largest_files(state: State<'_, AppState>, limit: usize) -> Vec<BigFile> {
    lock(&state.scan).as_ref().map_or_else(Vec::new, |d| {
        // Same rule as the suggestions: OS-owned entries are never ours to offer. The filter runs
        // before the cut, so a whole-drive scan still fills the list, and the protection lookups
        // are computed once for the whole walk.
        let protection = guard::Protection::new();
        view::biggest_files(&d.tree, &d.root, limit.clamp(1, 1000), |p| {
            !protection.is_protected(p)
        })
    })
}

/// Search over the current scan (name, size, kind, age). Empty until a scan has run.
#[tauri::command(async)]
pub fn search_files(state: State<'_, AppState>, query: Query) -> Vec<Hit> {
    lock(&state.scan).as_ref().map_or_else(Vec::new, |d| {
        let protection = guard::Protection::new();
        query::search(&d.tree, &d.root, &query, now(), |p| {
            !protection.is_protected(p)
        })
    })
}

/// Writes the results of `query` to `path` (chosen in the save dialog). The webview never sends
/// the rows: they are recomputed from the scan, so a report can only list what the scan holds.
#[tauri::command]
pub async fn export_report(
    state: State<'_, AppState>,
    query: Query,
    format: Format,
    path: String,
) -> Result<usize, String> {
    let target = PathBuf::from(&path);
    if target.is_dir() {
        return Err("escolha um arquivo, não uma pasta".into());
    }
    let (hits, root) = {
        let guard = lock(&state.scan);
        let d = guard.as_ref().ok_or("nenhuma análise")?;
        let protection = guard::Protection::new();
        let hits = query::search(&d.tree, &d.root, &query, now(), |p| {
            !protection.is_protected(p)
        });
        (hits, d.root.to_string_lossy().into_owned())
    };
    let body = export::render(&hits, format, &root, now());
    std::fs::write(&target, body).map_err(|e| format!("não foi possível salvar: {e}"))?;
    Ok(hits.len())
}
