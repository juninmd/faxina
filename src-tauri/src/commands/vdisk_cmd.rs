//! Compacting the virtual disks of WSL and Docker Desktop (Windows only).

use std::path::Path;
use std::sync::atomic::Ordering;

use tauri::State;

use super::{lock, AppState};
use crate::vdisk::{self, Compacted, VDisk};

#[tauri::command]
pub async fn find_vdisks(state: State<'_, AppState>) -> Result<Vec<VDisk>, String> {
    let found = tauri::async_runtime::spawn_blocking(vdisk::find)
        .await
        .map_err(|e| e.to_string())?;
    *lock(&state.vdisks) = found.iter().map(|d| d.path.clone()).collect();
    Ok(found)
}

/// Compacts a disk from the list last shown; any other path is refused before anything runs.
#[tauri::command]
pub async fn compact_vdisk(state: State<'_, AppState>, path: String) -> Result<Compacted, String> {
    listed(&state, &path)?;
    if state.compacting.swap(true, Ordering::SeqCst) {
        return Err("Já há uma compactação em andamento.".into());
    }
    let result = tauri::async_runtime::spawn_blocking(move || vdisk::compact(Path::new(&path)))
        .await
        .map_err(|e| e.to_string());
    state.compacting.store(false, Ordering::SeqCst);
    result?
}

fn listed(state: &AppState, path: &str) -> Result<(), String> {
    if lock(&state.vdisks).iter().any(|p| p == path) {
        Ok(())
    } else {
        Err("Esse disco virtual não está na lista. Procure de novo.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_disk_from_the_last_list_can_be_compacted() {
        let state = AppState::default();
        assert!(listed(&state, "C:/any.vhdx").is_err());
        *lock(&state.vdisks) = vec!["C:/L/Docker/wsl/disk/docker_data.vhdx".into()];
        assert!(listed(&state, "C:/L/Docker/wsl/disk/docker_data.vhdx").is_ok());
        assert!(listed(&state, "C:/L/Docker/wsl/disk/../../x.vhdx").is_err());
    }
}
