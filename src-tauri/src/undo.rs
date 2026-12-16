//! Putting back what the last removal sent to the trash. Only the items that removal trashed are
//! restored: a same-named item that was already in the trash, or arrived earlier, stays there.

use std::path::{Path, PathBuf};

use serde::Serialize;

/// What one trash removal sent away: the path the webview named and the canonical path removed.
#[derive(Clone, Debug, Default)]
#[cfg_attr(target_os = "macos", allow(dead_code))] // macOS has no restore; tests still cover it.
pub struct Trashed {
    /// Unix seconds taken just before the removal started and right after it ended: a later removal
    /// of the same path (a reinstall trashed again) is not ours to bring back.
    pub since: i64,
    pub until: i64,
    pub entries: Vec<(String, PathBuf)>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreReport {
    pub restored: Vec<String>,
    pub failed: Vec<RestoreFailure>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreFailure {
    pub path: String,
    pub error: String,
}

/// The trash stamps deletion in whole seconds; a clock tick between the stamp and ours is tolerated.
#[cfg_attr(target_os = "macos", allow(dead_code))] // macOS has no restore; tests still cover it.
const SLACK_SECS: i64 = 2;

#[cfg_attr(target_os = "macos", allow(dead_code))] // macOS has no restore; tests still cover it.
fn same_path(a: &Path, b: &Path) -> bool {
    if cfg!(windows) {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    } else {
        a == b
    }
}

/// For each entry, the index of the newest trash item that came from that path during the removal.
/// `items` is `(original path, deletion time)` per trash item.
#[cfg_attr(target_os = "macos", allow(dead_code))] // macOS has no restore; tests still cover it.
pub fn pick(batch: &Trashed, items: &[(PathBuf, i64)]) -> Vec<Option<usize>> {
    batch
        .entries
        .iter()
        .map(|(_, path)| {
            items
                .iter()
                .enumerate()
                .filter(|(_, (orig, at))| {
                    (batch.since - SLACK_SECS..=batch.until + SLACK_SECS).contains(at)
                        && same_path(orig, path)
                })
                .max_by_key(|(_, (_, at))| *at)
                .map(|(i, _)| i)
        })
        .collect()
}

#[cfg(any(windows, all(unix, not(target_os = "macos"))))]
/// `Err` when the trash cannot be read at all: nothing was tried, so the batch stays undoable.
pub fn restore(batch: &Trashed) -> Result<RestoreReport, String> {
    use trash::os_limited;
    let mut report = RestoreReport::default();
    let items = os_limited::list().map_err(|e| format!("Não foi possível ler a Lixeira: {e}"))?;
    let keys: Vec<(PathBuf, i64)> = items
        .iter()
        .map(|i| (i.original_path(), i.time_deleted))
        .collect();
    for ((raw, _), found) in batch.entries.iter().zip(pick(batch, &keys)) {
        let outcome = match found {
            None => Err("não está mais na Lixeira".to_string()),
            // One item per call, so a collision names its own path and the others still go back.
            Some(i) => os_limited::restore_all([items[i].clone()]).map_err(|e| match e {
                trash::Error::RestoreCollision { .. } => {
                    "já existe outro item nesse lugar; restaure pela Lixeira do sistema".to_string()
                }
                other => other.to_string(),
            }),
        };
        match outcome {
            Ok(()) => report.restored.push(raw.clone()),
            Err(error) => report.failed.push(RestoreFailure {
                path: raw.clone(),
                error,
            }),
        }
    }
    Ok(report)
}

#[cfg(not(any(windows, all(unix, not(target_os = "macos")))))]
pub fn restore(batch: &Trashed) -> Result<RestoreReport, String> {
    Ok(RestoreReport {
        restored: Vec::new(),
        failed: batch
            .entries
            .iter()
            .map(|(raw, _)| RestoreFailure {
                path: raw.clone(),
                error: "o macOS não deixa outro app restaurar; use “Colocar de Volta” no Finder"
                    .into(),
            })
            .collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn batch(paths: &[&str], since: i64) -> Trashed {
        Trashed {
            since,
            until: since + 10,
            entries: paths
                .iter()
                .map(|p| (p.to_string(), PathBuf::from(p)))
                .collect(),
        }
    }

    #[test]
    fn an_older_namesake_in_the_trash_is_never_picked() {
        let b = batch(&["/w/app/node_modules"], 1_000);
        let items = vec![
            // Trashed yesterday by the user: not ours.
            (PathBuf::from("/w/app/node_modules"), 900),
            (PathBuf::from("/w/other/node_modules"), 1_001),
            (PathBuf::from("/w/app/node_modules"), 1_001),
        ];
        assert_eq!(pick(&b, &items), vec![Some(2)]);
    }

    #[test]
    fn an_item_no_longer_in_the_trash_is_reported_missing() {
        let b = batch(&["/w/a", "/w/b"], 1_000);
        let items = vec![(PathBuf::from("/w/b"), 1_000)];
        assert_eq!(pick(&b, &items), vec![None, Some(0)]);
    }

    #[test]
    fn a_stamp_a_tick_early_still_belongs_to_the_removal() {
        let b = batch(&["/w/a"], 1_000);
        assert_eq!(pick(&b, &[(PathBuf::from("/w/a"), 999)]), vec![Some(0)]);
        assert_eq!(pick(&b, &[(PathBuf::from("/w/a"), 990)]), vec![None]);
    }

    #[test]
    fn a_later_removal_of_the_same_path_is_not_ours() {
        let b = batch(&["/w/app/node_modules"], 1_000);
        // Reinstalled and trashed again by hand an hour later.
        let items = vec![(PathBuf::from("/w/app/node_modules"), 4_600)];
        assert_eq!(pick(&b, &items), vec![None]);
    }

    #[test]
    fn the_newest_of_two_removals_of_the_same_path_is_picked() {
        let b = batch(&["/w/a"], 1_000);
        let items = vec![
            (PathBuf::from("/w/a"), 1_005),
            (PathBuf::from("/w/a"), 1_001),
        ];
        assert_eq!(pick(&b, &items), vec![Some(0)]);
    }

    /// Touches the real trash of the user running it, so it only runs on demand.
    #[test]
    #[ignore]
    #[cfg(any(windows, all(unix, not(target_os = "macos"))))]
    fn a_trashed_file_comes_back_to_its_folder() {
        let home = dirs::home_dir().unwrap();
        let dir = tempfile::tempdir_in(&home).unwrap();
        let file = dir.path().join("faxina-undo-test.txt");
        std::fs::write(&file, "x").unwrap();
        let since = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs() as i64;
        trash::delete(&file).unwrap();
        assert!(!file.exists());
        let report = restore(&Trashed {
            since,
            until: since + 5,
            entries: vec![("f".into(), file.clone())],
        })
        .unwrap();
        assert_eq!(
            report.restored,
            vec!["f".to_string()],
            "{:?}",
            report.failed
        );
        assert!(file.exists());
    }
}
