//! Machine-level helpers: home folder and the system trash.

use crate::recycle_bin::{self, RecycleBinInfo};

#[tauri::command]
pub fn home_dir() -> String {
    dirs::home_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default()
}

#[tauri::command]
pub fn recycle_bin_info() -> Result<RecycleBinInfo, String> {
    recycle_bin::info()
}

#[tauri::command]
pub fn empty_recycle_bin(
    expected_items: u64,
    expected_bytes: u64,
) -> Result<RecycleBinInfo, String> {
    recycle_bin::empty(expected_items, expected_bytes)
}
