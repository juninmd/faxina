//! Removal of paths picked on the map, the big files, duplicates and empty folders.

use std::path::{Path, PathBuf};

use tauri::State;

use super::{lock, AppState, DeleteReport, Failure};
use crate::{dupes, empty, guard, junk, remove, view};

fn disk_size(path: &Path) -> u64 {
    std::fs::symlink_metadata(path)
        .map(|m| {
            if m.is_dir() {
                junk::dir_size(path).0
            } else {
                m.len()
            }
        })
        .unwrap_or(0)
}

#[tauri::command]
pub async fn delete_paths(
    state: State<'_, AppState>,
    paths: Vec<String>,
    permanent: bool,
) -> Result<DeleteReport, String> {
    delete(&state, paths, permanent).await
}

/// `delete_paths` without the Tauri wrapper, so tests run the exact code the webview reaches.
async fn delete(
    state: &AppState,
    paths: Vec<String>,
    permanent: bool,
) -> Result<DeleteReport, String> {
    let mut roots: Vec<PathBuf> = Vec::new();
    // The scan already knows each folder's size; walking it again before deleting doubled the work.
    let known: Vec<Option<u64>> = {
        let scan = lock(&state.scan);
        if let Some(d) = scan.as_ref() {
            roots.push(d.root.clone());
        }
        paths
            .iter()
            .map(|raw| {
                let d = scan.as_ref()?;
                let segs = view::relative(&d.root, Path::new(raw))?;
                view::find(&d.tree, &segs).map(|n| n.size)
            })
            .collect()
    };
    if let Some(r) = lock(&state.dup_root).as_ref() {
        roots.push(r.clone());
    }
    if let Some(r) = lock(&state.empty_root).as_ref() {
        roots.push(r.clone());
    }
    let refused = dupes::refused_selection(&lock(&state.dup_groups), &paths);
    let shown_empty = lock(&state.empty_folders).clone();
    let since = super::now() as i64;
    let outcomes = tauri::async_runtime::spawn_blocking(move || {
        let sized: Vec<Result<(PathBuf, u64), String>> = paths
            .iter()
            .zip(known)
            .map(|(raw, known)| {
                if let Some(reason) = refused.get(raw) {
                    return Err(reason.clone());
                }
                if shown_empty.contains(raw) && !empty::still_empty(Path::new(raw)) {
                    return Err("A pasta não está mais vazia. Procure de novo.".into());
                }
                let p = guard::check(Path::new(raw), &roots)?;
                let size = known.unwrap_or_else(|| disk_size(&p));
                Ok((p, size))
            })
            .collect();
        let targets: Vec<PathBuf> = sized
            .iter()
            .filter_map(|s| s.as_ref().ok().map(|(p, _)| p.clone()))
            .collect();
        let mut removals = remove::remove_all(&targets, permanent).into_iter();
        paths
            .into_iter()
            .zip(sized)
            .map(|(raw, s)| match s {
                Err(e) => (raw, 0, None, Err(e)),
                Ok((canon, size)) => {
                    let r = removals.next().expect("one removal per guarded path");
                    // A nested target went inside its parent: restoring the parent brings it back.
                    let own = (!r.nested).then_some(canon);
                    (raw, if r.nested { 0 } else { size }, own, r.result)
                }
            })
            .collect::<Vec<_>>()
    })
    .await
    .map_err(|e| e.to_string())?;

    let mut report = DeleteReport::default();
    let mut scan = lock(&state.scan);
    let mut trashed = Vec::new();
    for (raw, size, canon, result) in outcomes {
        match result {
            Ok(()) => {
                if let (false, Some(c)) = (permanent, canon) {
                    trashed.push((raw.clone(), c));
                }
                if let Some(d) = scan.as_mut() {
                    if let Some(segs) = view::relative(&d.root, Path::new(&raw)) {
                        view::remove(&mut d.tree, &segs);
                    }
                }
                report.freed += size;
                report.deleted.push(raw);
            }
            Err(error) => report.failed.push(Failure { path: raw, error }),
        }
    }
    dupes::forget_deleted(&mut lock(&state.dup_groups), &report.deleted);
    // "The last cleanup" is the newest one that removed anything; a permanent one has no undo.
    if !report.deleted.is_empty() {
        *lock(&state.last_trashed) = (!trashed.is_empty()).then_some(crate::undo::Trashed {
            since,
            until: super::now() as i64,
            entries: trashed,
        });
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::ScanData;
    use crate::dupes::DupGroup;
    use crate::model::Node;

    #[test]
    fn delete_paths_enforces_safety_and_updates_state() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().to_path_buf();
        let file_a = root.join("a.txt");
        let file_b = root.join("b.txt");
        let file_outside = tempfile::NamedTempFile::new().unwrap();

        std::fs::write(&file_a, "hello").unwrap();
        std::fs::write(&file_b, "world!").unwrap();

        let state = AppState::default();
        *lock(&state.scan) = Some(ScanData {
            root: root.clone(),
            tree: Node {
                name: "root".into(),
                size: 11,
                files: 2,
                modified: 0,
                kind: crate::model::Kind::Other,
                is_dir: true,
                grouped: false,
                reclaimable: false,
                children: vec![
                    Node {
                        name: "a.txt".into(),
                        size: 5,
                        files: 1,
                        modified: 0,
                        kind: crate::model::Kind::Other,
                        is_dir: false,
                        grouped: false,
                        reclaimable: false,
                        children: vec![],
                    },
                    Node {
                        name: "b.txt".into(),
                        size: 6,
                        files: 1,
                        modified: 0,
                        kind: crate::model::Kind::Other,
                        is_dir: false,
                        grouped: false,
                        reclaimable: false,
                        children: vec![],
                    },
                ],
            },
        });

        // Outside path is refused
        let paths = vec![
            file_a.to_string_lossy().to_string(),
            file_outside.path().to_string_lossy().to_string(),
        ];
        let report = tauri::async_runtime::block_on(delete(&state, paths, true)).unwrap();

        assert_eq!(report.deleted.len(), 1);
        assert_eq!(report.failed.len(), 1);
        assert!(!file_a.exists());
        assert!(file_outside.path().exists());
        assert_eq!(report.freed, 5);
        // A permanent removal leaves nothing to undo.
        assert!(lock(&state.last_trashed).is_none());

        // Verify state tree was updated in memory
        let scan = lock(&state.scan);
        assert_eq!(scan.as_ref().unwrap().tree.size, 6);
    }

    #[test]
    fn delete_paths_refuses_when_dupe_invariants_broken() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().to_path_buf();
        let file_a = root.join("copy1.txt");
        let file_b = root.join("copy2.txt");
        std::fs::write(&file_a, "duplicate").unwrap();
        std::fs::write(&file_b, "duplicate").unwrap();

        let state = AppState::default();
        *lock(&state.dup_root) = Some(root.clone());

        let groups = vec![DupGroup {
            hash: "testhash".into(),
            size: 9,
            files: vec![
                dupes::DupFile {
                    path: file_a.to_string_lossy().to_string(),
                    modified: 100,
                },
                dupes::DupFile {
                    path: file_b.to_string_lossy().to_string(),
                    modified: 100,
                },
            ],
        }];
        *lock(&state.dup_groups) = dupes::expected_of(&groups);

        // Attempting to delete BOTH copies of a duplicate group must be refused
        let paths = vec![
            file_a.to_string_lossy().to_string(),
            file_b.to_string_lossy().to_string(),
        ];
        let refused = dupes::refused_selection(&lock(&state.dup_groups), &paths);
        assert!(
            refused.contains_key(&paths[0]),
            "refuses deleting all copies"
        );
        assert!(
            refused.contains_key(&paths[1]),
            "refuses deleting all copies"
        );
    }
}
