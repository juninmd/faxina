//! The one way this module runs git: read-only, cleared environment, bounded in time.

use std::env;
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// A hostile checkout (pipe-shaped config, pathologically slow index) must not hang a search.
const GIT_TIMEOUT: Duration = Duration::from_secs(30);

/// Windows flag: git is a console program and would otherwise flash a terminal per call.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Read-only git call with a minimal environment: inherited `GIT_*` variables could otherwise
/// point the checks at another repository, and `core.fsmonitor` would run a command from the
/// scanned checkout. `GIT_OPTIONAL_LOCKS=0` keeps a search from writing the index.
pub(super) fn git(dir: &Path, args: &[&str]) -> Result<String, String> {
    let mut command = Command::new("git");
    command.env_clear();
    for key in [
        "PATH",
        "SystemRoot",
        "windir",
        "ComSpec",
        "PATHEXT",
        "TEMP",
        "TMP",
        // Machine-level config stays in play so `core.autocrlf` and `filter.lfs` behave as in the
        // user's own git; a repository can only *name* a filter, never provide the program.
        "HOME",
        "USERPROFILE",
        "HOMEDRIVE",
        "HOMEPATH",
        "XDG_CONFIG_HOME",
    ] {
        if let Some(value) = env::var_os(key) {
            command.env(key, value);
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_PAGER", "cat")
        .env("LC_ALL", "C")
        .arg("--no-pager")
        .arg("-c")
        .arg("core.fsmonitor=false")
        .arg("-c")
        .arg("core.useBuiltinFSMonitor=false")
        // Signature display would make `git log` spawn the repository's `gpg.program`.
        .arg("-c")
        .arg("log.showSignature=false")
        .arg("-C")
        .arg(dir)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "git não encontrado no PATH".to_string()
            } else {
                format!("git não executou: {e}")
            }
        })?;
    // Drain both pipes while the child runs: a full pipe would block it and the deadline would
    // fire on a process that is merely talking. The channel bounds the wait even when a
    // grandchild keeps the pipe open after the child is killed.
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let out = drain(stdout);
    let err = drain(stderr);
    let deadline = Instant::now() + GIT_TIMEOUT;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(20));
            }
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("git não respondeu a tempo".to_string());
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("git não executou: {e}"));
            }
        }
    };
    let stdout = out.recv_timeout(Duration::from_secs(1)).unwrap_or_default();
    let stderr = err.recv_timeout(Duration::from_secs(1)).unwrap_or_default();
    if !status.success() {
        let stderr = String::from_utf8_lossy(&stderr);
        let first = stderr.lines().next().unwrap_or("").trim();
        return Err(if first.is_empty() {
            "git recusou o repositório".to_string()
        } else if first.contains("dubious ownership") {
            "git recusou o repositório: dono da pasta diferente do usuário atual".to_string()
        } else {
            format!("git recusou o repositório: {first}")
        });
    }
    Ok(String::from_utf8_lossy(&stdout).into_owned())
}

/// Reads a child pipe on its own thread; the receiver stops waiting even if a descendant keeps
/// the pipe open.
fn drain(mut pipe: impl Read + Send + 'static) -> mpsc::Receiver<Vec<u8>> {
    let (send, recv) = mpsc::channel();
    std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = pipe.read_to_end(&mut buf);
        let _ = send.send(buf);
    });
    recv
}
