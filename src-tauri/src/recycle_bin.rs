//! The system trash on every OS: its size, and emptying it only when it still holds what the user
//! saw. Windows asks the shell; Linux reads the freedesktop trash; macOS reads `~/.Trash`.

use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecycleBinInfo {
    pub bytes: u64,
    pub items: u64,
}

/// Emptying deletes for good, so it only runs on the contents the confirmation showed.
fn unchanged(current: RecycleBinInfo, items: u64, bytes: u64) -> Result<(), String> {
    if current.items != items || current.bytes != bytes {
        return Err(
            "A Lixeira mudou desde a análise. Atualize os dados e revise novamente.".into(),
        );
    }
    Ok(())
}

pub use imp::{empty, info};

#[cfg(windows)]
mod imp {
    use super::{unchanged, RecycleBinInfo};
    use windows_sys::Win32::UI::Shell::{
        SHEmptyRecycleBinW, SHQueryRecycleBinW, SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI,
        SHERB_NOSOUND, SHQUERYRBINFO,
    };

    pub fn info() -> Result<RecycleBinInfo, String> {
        let mut info = SHQUERYRBINFO {
            cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
            ..Default::default()
        };
        let result = unsafe { SHQueryRecycleBinW(std::ptr::null(), &mut info) };
        if result < 0 {
            return Err(format!(
                "Não foi possível consultar a Lixeira (HRESULT 0x{:08X}).",
                result as u32
            ));
        }
        Ok(RecycleBinInfo {
            bytes: info.i64Size.max(0) as u64,
            items: info.i64NumItems.max(0) as u64,
        })
    }

    pub fn empty(items: u64, bytes: u64) -> Result<RecycleBinInfo, String> {
        let current = info()?;
        unchanged(current, items, bytes)?;
        if current.items == 0 {
            return Ok(current);
        }
        let flags = SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND;
        let result = unsafe { SHEmptyRecycleBinW(std::ptr::null_mut(), std::ptr::null(), flags) };
        if result < 0 {
            return Err(format!(
                "Não foi possível esvaziar a Lixeira (HRESULT 0x{:08X}).",
                result as u32
            ));
        }
        info()
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
mod imp {
    use std::path::{Path, PathBuf};

    use trash::{os_limited, TrashItem};

    use super::{unchanged, RecycleBinInfo};

    /// Where a freedesktop item's data lives: `<trash>/info/X.trashinfo` holds `<trash>/files/X`.
    pub(super) fn stored(info_file: &Path) -> Option<PathBuf> {
        let trash = info_file.parent()?.parent()?;
        Some(trash.join("files").join(info_file.file_stem()?))
    }

    fn size(item: &TrashItem) -> u64 {
        let Some(path) = stored(Path::new(&item.id)) else {
            return 0;
        };
        match std::fs::symlink_metadata(&path) {
            Ok(m) if m.is_dir() && !crate::scan::is_link(&m) => crate::junk::dir_size(&path).0,
            Ok(m) => m.len(),
            Err(_) => 0,
        }
    }

    fn measure(items: &[TrashItem]) -> RecycleBinInfo {
        RecycleBinInfo {
            bytes: items.iter().map(size).sum(),
            items: items.len() as u64,
        }
    }

    fn list() -> Result<Vec<TrashItem>, String> {
        os_limited::list().map_err(|e| format!("Não foi possível consultar a Lixeira: {e}"))
    }

    pub fn info() -> Result<RecycleBinInfo, String> {
        Ok(measure(&list()?))
    }

    pub fn empty(items: u64, bytes: u64) -> Result<RecycleBinInfo, String> {
        let listed = list()?;
        unchanged(measure(&listed), items, bytes)?;
        // Only what was measured goes: an item trashed after this point stays.
        os_limited::purge_all(&listed)
            .map_err(|e| format!("Não foi possível esvaziar a Lixeira: {e}"))?;
        info()
    }
}

#[cfg(target_os = "macos")]
mod imp {
    use std::fs;
    use std::io::ErrorKind;
    use std::path::PathBuf;

    use super::{unchanged, RecycleBinInfo};

    fn trash_dir() -> Result<PathBuf, String> {
        dirs::home_dir()
            .map(|h| h.join(".Trash"))
            .ok_or_else(|| "Pasta pessoal não encontrada.".to_string())
    }

    /// The entries of `~/.Trash` with their sizes; Finder's own `.DS_Store` is not an item.
    fn entries() -> Result<Vec<(PathBuf, u64)>, String> {
        let dir = trash_dir()?;
        let rd = match fs::read_dir(&dir) {
            Ok(rd) => rd,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) if e.kind() == ErrorKind::PermissionDenied => {
                return Err("O macOS não deixou ler a Lixeira. Dê Acesso Total ao Disco ao Faxina em Ajustes do Sistema › Privacidade e Segurança.".into())
            }
            Err(e) => return Err(format!("Não foi possível consultar a Lixeira: {e}")),
        };
        Ok(rd
            .flatten()
            .filter(|e| e.file_name() != ".DS_Store")
            .map(|e| {
                let path = e.path();
                let size = match fs::symlink_metadata(&path) {
                    Ok(m) if m.is_dir() => crate::junk::dir_size(&path).0,
                    Ok(m) => m.len(),
                    Err(_) => 0,
                };
                (path, size)
            })
            .collect())
    }

    fn measure(list: &[(PathBuf, u64)]) -> RecycleBinInfo {
        RecycleBinInfo {
            bytes: list.iter().map(|(_, s)| s).sum(),
            items: list.len() as u64,
        }
    }

    pub fn info() -> Result<RecycleBinInfo, String> {
        Ok(measure(&entries()?))
    }

    pub fn empty(items: u64, bytes: u64) -> Result<RecycleBinInfo, String> {
        let listed = entries()?;
        unchanged(measure(&listed), items, bytes)?;
        // Only what was measured goes, each entry removed without following links.
        let mut first_error = None;
        for (path, _) in &listed {
            let removed = match fs::symlink_metadata(path) {
                Ok(m) if m.is_dir() => fs::remove_dir_all(path),
                Ok(_) => fs::remove_file(path),
                Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
                Err(e) => Err(e),
            };
            if let Err(e) = removed {
                first_error.get_or_insert(e);
            }
        }
        if let Some(e) = first_error {
            return Err(format!("Parte da Lixeira não pôde ser apagada: {e}"));
        }
        info()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emptying_refuses_a_trash_that_changed_since_it_was_shown() {
        let shown = RecycleBinInfo {
            bytes: 10,
            items: 2,
        };
        assert!(unchanged(shown, 2, 10).is_ok());
        assert!(unchanged(
            RecycleBinInfo {
                bytes: 11,
                items: 2
            },
            2,
            10
        )
        .is_err());
        assert!(unchanged(
            RecycleBinInfo {
                bytes: 10,
                items: 3
            },
            2,
            10
        )
        .is_err());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    #[test]
    fn a_freedesktop_item_is_measured_from_its_files_entry() {
        let got = imp::stored(std::path::Path::new(
            "/h/.local/share/Trash/info/a b.txt.trashinfo",
        ));
        assert_eq!(
            got,
            Some(std::path::PathBuf::from(
                "/h/.local/share/Trash/files/a b.txt"
            ))
        );
    }

    /// Reads the real trash of the user running it, so it only runs on demand.
    #[cfg(all(unix, not(target_os = "macos")))]
    #[test]
    #[ignore]
    fn the_linux_trash_counts_what_was_just_trashed() {
        let dir = tempfile::tempdir_in(dirs::home_dir().unwrap()).unwrap();
        let before = info().unwrap();
        let file = dir.path().join("faxina-bin-test.bin");
        std::fs::write(&file, [1u8; 4096]).unwrap();
        trash::delete(&file).unwrap();
        let after = info().unwrap();
        assert_eq!(after.items, before.items + 1);
        assert_eq!(after.bytes, before.bytes + 4096);
        // Stale numbers never empty anything.
        assert!(empty(before.items, before.bytes).is_err());
        let ours: Vec<_> = trash::os_limited::list()
            .unwrap()
            .into_iter()
            .filter(|i| i.original_parent == dir.path())
            .collect();
        trash::os_limited::purge_all(ours).unwrap();
    }
}
