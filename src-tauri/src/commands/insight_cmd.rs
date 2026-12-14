//! Read-only views over data the app already keeps: forgotten downloads in the current scan and
//! the size trend of the scanned folder across the saved history.

use std::path::{Path, PathBuf};

use super::{lock, now, AppState};
use crate::model::BigFile;
use crate::trend::{self, Trend};
use crate::{downloads, guard, history};

/// The Downloads folder as the scan sees it: the raw path first, then the canonical one, because
/// a scan root picked in the dialog may be either.
fn downloads_dirs() -> Vec<PathBuf> {
    let Some(raw) = dirs::download_dir() else {
        return Vec::new();
    };
    let canonical = guard::dunce(&raw).ok();
    std::iter::once(raw).chain(canonical).collect()
}

/// Installers, disk images and archives in Downloads unchanged for `months`, biggest first.
/// Empty until a scan covering Downloads has run. Never reads the disk.
#[tauri::command(async)]
pub fn forgotten_downloads(state: tauri::State<'_, AppState>, months: u32) -> Vec<BigFile> {
    let min_secs = u64::from(months.clamp(1, 120)) * 30 * 24 * 3600;
    let dirs = downloads_dirs();
    lock(&state.scan).as_ref().map_or_else(Vec::new, |d| {
        let protection = guard::Protection::new();
        dirs.iter()
            .map(|dl| {
                downloads::forgotten(&d.tree, &d.root, dl, now(), min_secs, |p: &Path| {
                    !protection.is_protected(p)
                })
            })
            .find(|found| !found.is_empty())
            .unwrap_or_default()
    })
}

/// The size of the scanned folder across the saved scans. `None` before the second scan of it.
#[tauri::command(async)]
pub fn get_trend(state: tauri::State<'_, AppState>) -> Option<Trend> {
    let root = lock(&state.scan)
        .as_ref()
        .map(|d| d.root.to_string_lossy().into_owned())?;
    trend::of(&history::load()?, &root)
}
