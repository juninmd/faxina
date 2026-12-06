//! Which programs hold a file open, so a refused removal can name the one to close.

use std::path::Path;

/// Names shown in a reason; a long list only buries the program that matters.
const SHOWN: usize = 3;

/// Programs holding `path` open, as Windows names them (Restart Manager). Empty when unknown.
#[cfg(windows)]
pub fn holders(path: &Path) -> Vec<String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::RestartManager::{
        RmEndSession, RmStartSession, CCH_RM_SESSION_KEY,
    };

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut session = 0u32;
    let mut key = [0u16; CCH_RM_SESSION_KEY as usize + 1];
    // SAFETY: both out-pointers are valid for the call; the key buffer has the documented size.
    if unsafe { RmStartSession(&mut session, 0, key.as_mut_ptr()) } != ERROR_SUCCESS {
        return Vec::new();
    }
    let names = registered(session, &wide);
    // SAFETY: the session was started above and is ended exactly once.
    unsafe { RmEndSession(session) };
    names
}

#[cfg(windows)]
fn registered(session: u32, wide: &[u16]) -> Vec<String> {
    use windows_sys::Win32::Foundation::{ERROR_MORE_DATA, ERROR_SUCCESS};
    use windows_sys::Win32::System::RestartManager::{
        RmGetList, RmRegisterResources, RM_PROCESS_INFO,
    };

    let files = [wide.as_ptr()];
    // SAFETY: `files` holds one NUL-terminated UTF-16 path that outlives the call.
    let ok = unsafe {
        RmRegisterResources(
            session,
            1,
            files.as_ptr(),
            0,
            std::ptr::null(),
            0,
            std::ptr::null(),
        )
    };
    if ok != ERROR_SUCCESS {
        return Vec::new();
    }
    // SAFETY: RM_PROCESS_INFO is plain data; all-zero is a valid value.
    let blank: RM_PROCESS_INFO = unsafe { std::mem::zeroed() };
    let mut infos = vec![blank; 8];
    // The list can grow between the size query and the read; a few tries are enough.
    for _ in 0..3 {
        let (mut needed, mut count, mut reasons) = (0u32, infos.len() as u32, 0u32);
        // SAFETY: `infos` has room for `count` entries; the other out-pointers are valid.
        let got = unsafe {
            RmGetList(
                session,
                &mut needed,
                &mut count,
                infos.as_mut_ptr(),
                &mut reasons,
            )
        };
        match got {
            ERROR_SUCCESS => {
                return infos[..count as usize]
                    .iter()
                    .map(|i| utf16_name(&i.strAppName))
                    .collect()
            }
            ERROR_MORE_DATA => infos.resize(needed as usize, blank),
            _ => return Vec::new(),
        }
    }
    Vec::new()
}

#[cfg(not(windows))]
pub fn holders(_: &Path) -> Vec<String> {
    Vec::new()
}

/// A fixed-size, NUL-padded UTF-16 name.
#[cfg_attr(not(windows), allow(dead_code))]
fn utf16_name(raw: &[u16]) -> String {
    let len = raw.iter().position(|&c| c == 0).unwrap_or(raw.len());
    String::from_utf16_lossy(&raw[..len]).trim().to_string()
}

/// "Word, Chrome e mais 2" for a reason, or None when nobody is known to hold the file.
pub fn describe(names: &[String]) -> Option<String> {
    let mut unique: Vec<&str> = Vec::new();
    for n in names.iter().map(|n| n.trim()).filter(|n| !n.is_empty()) {
        if !unique.contains(&n) {
            unique.push(n);
        }
    }
    let (shown, rest) = unique.split_at(unique.len().min(SHOWN));
    match (shown, rest.len()) {
        ([], _) => None,
        (_, 0) => Some(shown.join(", ")),
        (_, n) => Some(format!("{} e mais {n}", shown.join(", "))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn the_programs_holding_a_file_are_named_once_each() {
        assert_eq!(
            describe(&names(&["Microsoft Word", " Microsoft Word ", "Chrome"])),
            Some("Microsoft Word, Chrome".into())
        );
    }

    #[test]
    fn a_long_list_keeps_the_first_programs_and_counts_the_rest() {
        let many = names(&["A", "B", "C", "D", "E"]);
        assert_eq!(describe(&many), Some("A, B, C e mais 2".into()));
    }

    #[test]
    fn nobody_known_gives_no_name() {
        assert_eq!(describe(&[]), None);
        assert_eq!(describe(&names(&["", "  "])), None);
    }

    #[test]
    fn a_padded_utf16_name_is_cut_at_the_terminator() {
        let mut raw = [0u16; 16];
        for (i, c) in "Explorador".encode_utf16().enumerate() {
            raw[i] = c;
        }
        assert_eq!(utf16_name(&raw), "Explorador");
    }

    #[test]
    fn a_file_nobody_holds_has_no_holders() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("free.txt");
        std::fs::write(&file, b"x").unwrap();
        assert!(holders(&file).is_empty());
    }

    /// Our own open handle without share-delete makes this test process the holder.
    #[cfg(windows)]
    #[test]
    fn a_file_held_open_names_the_program_holding_it() {
        use std::os::windows::fs::OpenOptionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("held.txt");
        std::fs::write(&file, b"x").unwrap();
        let _handle = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(&file)
            .unwrap();
        // describe drops blank names: a holder Windows could not name would not help the user.
        assert!(
            describe(&holders(&file)).is_some(),
            "the test process holds it"
        );
    }
}
