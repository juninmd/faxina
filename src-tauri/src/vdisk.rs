//! Virtual disks of WSL and Docker Desktop (`ext4.vhdx`, `docker_data.vhdx`). They grow when Linux
//! writes and never shrink when it deletes; compacting returns the free space inside to Windows
//! without deleting a single file. Only disks found in their known folders are ever touched.

use std::path::{Path, PathBuf};

use serde::Serialize;

/// Programs that restart the WSL machine on their own: compacting under them would fail midway.
// Tested on every OS; only the Windows compaction uses it.
#[cfg_attr(not(windows), allow(dead_code))]
const BLOCKERS: &[&str] = &["docker desktop", "com.docker.backend"];

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VDisk {
    pub path: String,
    pub label: String,
    pub size: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Compacted {
    pub before: u64,
    pub after: u64,
}

/// A readable name: Docker's disk, a Store distribution, or one installed by `wsl --install`.
pub fn label(path: &Path) -> String {
    let parts: Vec<String> = path
        .components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect();
    let lower: Vec<String> = parts.iter().map(|p| p.to_lowercase()).collect();
    if lower.iter().any(|p| p == "docker") {
        return "Docker Desktop".into();
    }
    if let Some(i) = lower.iter().position(|p| p == "packages") {
        if let Some(pkg) = parts.get(i + 1) {
            let name = pkg.split('_').next().unwrap_or(pkg);
            // The publisher comes first: `CanonicalGroupLimited.Ubuntu22.04LTS` reads `Ubuntu22.04LTS`.
            let distro = name.split_once('.').map_or(name, |(_, d)| d);
            return format!("{distro} (WSL)");
        }
    }
    "Distribuição WSL".into()
}

/// The diskpart script that compacts one disk. The path comes from `find`; a quote in it would end
/// the argument early, so such a path is refused rather than escaped.
// Tested on every OS; only the Windows compaction calls it.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn diskpart_script(path: &Path) -> Result<String, String> {
    let p = path.to_string_lossy();
    if p.contains('"') || p.contains('\n') || p.contains('\r') {
        return Err("caminho do disco virtual inválido".into());
    }
    Ok(format!(
        "select vdisk file=\"{p}\"\r\nattach vdisk readonly\r\ncompact vdisk\r\ndetach vdisk\r\nexit\r\n"
    ))
}

/// The open programs among `BLOCKERS`, for the message that asks to close them.
// Tested on every OS; only the Windows compaction calls it.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn blockers(running: &std::collections::HashSet<String>) -> Vec<&'static str> {
    BLOCKERS
        .iter()
        .copied()
        .filter(|b| running.contains(*b))
        .collect()
}

fn vhdx_in(dir: &Path, names: &[&str], depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    for e in rd.flatten() {
        let Ok(meta) = e.metadata() else { continue };
        if crate::scan::is_link(&meta) {
            continue;
        }
        let name = e.file_name().to_string_lossy().to_lowercase();
        if meta.is_file() && names.contains(&name.as_str()) {
            out.push(e.path());
        } else if meta.is_dir() && depth > 0 {
            vhdx_in(&e.path(), names, depth - 1, out);
        }
    }
}

/// Every WSL or Docker disk in its known folders under `local` (`%LOCALAPPDATA%`).
pub fn find_in(local: &Path) -> Vec<VDisk> {
    let mut found = Vec::new();
    vhdx_in(
        &local.join("Docker").join("wsl"),
        &["docker_data.vhdx", "ext4.vhdx"],
        3,
        &mut found,
    );
    // Store distributions keep theirs in `Packages/<package>/LocalState/ext4.vhdx`.
    if let Ok(rd) = std::fs::read_dir(local.join("Packages")) {
        for pkg in rd.flatten() {
            let disk = pkg.path().join("LocalState").join("ext4.vhdx");
            if disk.is_file() {
                found.push(disk);
            }
        }
    }
    vhdx_in(&local.join("wsl"), &["ext4.vhdx"], 1, &mut found);
    found.sort();
    found.dedup();
    found
        .into_iter()
        .filter_map(|p| {
            let size = std::fs::metadata(&p).ok()?.len();
            Some(VDisk {
                label: label(&p),
                path: p.to_string_lossy().into_owned(),
                size,
            })
        })
        .collect()
}

pub fn find() -> Vec<VDisk> {
    if !cfg!(windows) {
        return Vec::new();
    }
    dirs::data_local_dir()
        .map(|l| find_in(&l))
        .unwrap_or_default()
}

/// Compacts one disk found by `find`: stops WSL, then runs diskpart elevated (one UAC prompt).
#[cfg(windows)]
pub fn compact(path: &Path) -> Result<Compacted, String> {
    let open = blockers(&crate::junk::running_processes());
    if !open.is_empty() {
        return Err(format!(
            "Feche o Docker Desktop antes de compactar ({}).",
            open.join(", ")
        ));
    }
    let before = std::fs::metadata(path)
        .map_err(|e| format!("disco virtual não encontrado: {e}"))?
        .len();
    let script = diskpart_script(path)?;
    shutdown_wsl()?;
    let file = script_file(&script)?;
    let result = win::run_elevated("diskpart.exe", &format!("/s \"{}\"", file.display()));
    let _ = std::fs::remove_file(&file);
    result?;
    let after = std::fs::metadata(path).map(|m| m.len()).unwrap_or(before);
    Ok(Compacted { before, after })
}

#[cfg(not(windows))]
pub fn compact(_path: &Path) -> Result<Compacted, String> {
    Err("Compactar discos virtuais só existe no Windows.".into())
}

/// The script runs as administrator, so it goes to a fresh file with an unguessable name that no
/// other file could already occupy (`create_new`), never to a reused path.
#[cfg(windows)]
fn script_file(script: &str) -> Result<PathBuf, String> {
    use std::io::Write;
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let file = std::env::temp_dir().join(format!(
        "faxina-compact-{}-{nonce:x}.txt",
        std::process::id()
    ));
    let mut f = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&file)
        .map_err(|e| format!("não foi possível preparar a compactação: {e}"))?;
    f.write_all(script.as_bytes()).map_err(|e| e.to_string())?;
    Ok(file)
}

/// `wsl --shutdown` with a deadline: the disk cannot be compacted while a distribution uses it.
#[cfg(windows)]
fn shutdown_wsl() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::time::{Duration, Instant};
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut child = std::process::Command::new("wsl.exe")
        .arg("--shutdown")
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("não foi possível desligar o WSL: {e}"))?;
    let deadline = Instant::now() + Duration::from_secs(60);
    loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) if status.success() => return Ok(()),
            Some(status) => return Err(format!("o WSL não desligou ({status})")),
            None if Instant::now() > deadline => {
                let _ = child.kill();
                return Err("o WSL demorou demais para desligar".into());
            }
            None => std::thread::sleep(Duration::from_millis(200)),
        }
    }
}

#[cfg(windows)]
mod win {
    use std::os::windows::ffi::OsStrExt;

    use windows_sys::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject};
    use windows_sys::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
    };

    /// Compacting a big disk takes minutes; past this the user is told instead of waiting forever.
    const DEADLINE_MS: u32 = 30 * 60 * 1000;

    fn wide(s: &str) -> Vec<u16> {
        std::ffi::OsStr::new(s).encode_wide().chain([0]).collect()
    }

    /// Runs `file` with `params` through the "runas" verb (UAC) and waits for its exit code.
    pub fn run_elevated(file: &str, params: &str) -> Result<(), String> {
        let (verb, file, params) = (wide("runas"), wide(file), wide(params));
        let mut info = SHELLEXECUTEINFOW {
            cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
            lpVerb: verb.as_ptr(),
            lpFile: file.as_ptr(),
            lpParameters: params.as_ptr(),
            nShow: 0, // SW_HIDE
            ..Default::default()
        };
        if unsafe { ShellExecuteExW(&mut info) } == 0 || info.hProcess.is_null() {
            return Err("a permissão de administrador foi negada".into());
        }
        let waited = unsafe { WaitForSingleObject(info.hProcess, DEADLINE_MS) };
        let mut code = 1u32;
        let got = unsafe { GetExitCodeProcess(info.hProcess, &mut code) };
        unsafe { CloseHandle(info.hProcess) };
        if waited != WAIT_OBJECT_0 {
            return Err("a compactação passou de 30 minutos e foi deixada rodando".into());
        }
        if got == 0 || code != 0 {
            return Err(format!("o diskpart terminou com erro ({code})"));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_name_docker_store_distributions_and_installed_ones() {
        let local = Path::new("/L");
        assert_eq!(
            label(&local.join("Docker/wsl/disk/docker_data.vhdx")),
            "Docker Desktop"
        );
        assert_eq!(
            label(&local.join(
                "Packages/CanonicalGroupLimited.Ubuntu22.04LTS_79rhkp1fndgsc/LocalState/ext4.vhdx"
            )),
            "Ubuntu22.04LTS (WSL)"
        );
        assert_eq!(
            label(&local.join("wsl/{0a1b}/ext4.vhdx")),
            "Distribuição WSL"
        );
    }

    #[test]
    fn a_path_that_would_break_the_diskpart_quote_is_refused() {
        assert!(diskpart_script(Path::new("C:/x\"\r\nclean")).is_err());
        let ok = diskpart_script(Path::new("C:/L/Docker/wsl/disk/docker_data.vhdx")).unwrap();
        assert!(ok.starts_with("select vdisk file=\"C:/L/Docker/wsl/disk/docker_data.vhdx\""));
        assert!(ok.contains("attach vdisk readonly"));
        // Never anything that writes beyond the compaction.
        assert!(!ok.to_lowercase().contains("clean"));
    }

    #[test]
    fn docker_desktop_blocks_and_other_programs_do_not() {
        let running = ["docker desktop".to_string(), "code".to_string()].into();
        assert_eq!(blockers(&running), vec!["docker desktop"]);
    }

    #[test]
    fn only_disks_in_their_known_folders_are_found() {
        let tmp = tempfile::tempdir().unwrap();
        let local = tmp.path();
        let docker = local.join("Docker/wsl/disk");
        let store = local.join("Packages/Some.Debian_abc/LocalState");
        let stray = local.join("Projects/vm");
        for d in [&docker, &store, &stray] {
            std::fs::create_dir_all(d).unwrap();
        }
        std::fs::write(docker.join("docker_data.vhdx"), [0u8; 10]).unwrap();
        std::fs::write(store.join("ext4.vhdx"), [0u8; 5]).unwrap();
        std::fs::write(stray.join("ext4.vhdx"), [0u8; 5]).unwrap();
        let found = find_in(local);
        let labels: Vec<&str> = found.iter().map(|d| d.label.as_str()).collect();
        assert_eq!(labels, vec!["Docker Desktop", "Debian (WSL)"]);
        assert_eq!(found[0].size, 10);
    }
}
