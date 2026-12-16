//! Undo of the last removal to the trash.

use tauri::State;

use super::{lock, AppState};
use crate::undo::{self, RestoreReport};

/// Puts back what the last `delete_paths` sent to the trash. Takes no paths: only that removal's
/// own items can come back, and each at most once.
#[tauri::command]
pub async fn restore_last(state: State<'_, AppState>) -> Result<RestoreReport, String> {
    restore(&state).await
}

async fn restore(state: &AppState) -> Result<RestoreReport, String> {
    let batch = lock(&state.last_trashed).take().ok_or_else(|| {
        "Nada para desfazer: a última limpeza não foi para a Lixeira.".to_string()
    })?;
    let (outcome, batch) =
        tauri::async_runtime::spawn_blocking(move || (undo::restore(&batch), batch))
            .await
            .map_err(|e| e.to_string())?;
    if outcome.is_err() {
        // Nothing was tried: the same removal can still be undone once the trash reads again.
        lock(&state.last_trashed).get_or_insert(batch);
    }
    outcome
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_to_undo_without_a_trash_removal() {
        let state = AppState::default();
        let err = tauri::async_runtime::block_on(restore(&state)).unwrap_err();
        assert!(err.contains("Nada para desfazer"));
    }
}
