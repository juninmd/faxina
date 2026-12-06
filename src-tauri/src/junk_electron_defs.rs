//! More Electron apps (launchers, streaming, notes, dev and infra tools) on every OS. Same cache,
//! GPU, crash and log folders as `junk_apps_defs`; the app's profile, local storage and IndexedDB
//! stay. Folder names follow Electron's `userData` (`Roaming` / `Application Support` /
//! `~/.config`); where Winapp2.ini (CC BY-SA 4.0) lists the app, its folder name was checked there.

use crate::junk_apps_defs::electron;
use crate::junk_defs::{caches, Base, JunkDef};
use crate::junk_groups::*;

pub fn definitions() -> Vec<JunkDef> {
    vec![
        electron!(
            "heroic",
            "Heroic Games Launcher (cache e logs)",
            JOGOS,
            "heroic"
        ),
        electron!(
            "curseforge",
            "CurseForge (cache e logs)",
            JOGOS,
            "CurseForge"
        ),
        electron!(
            "humble-app",
            "Humble App (cache e logs)",
            JOGOS,
            "Humble App"
        ),
        electron!(
            "badlion",
            "Badlion Client (cache e logs)",
            JOGOS,
            "Badlion Client"
        ),
        electron!("tidal", "TIDAL (cache e logs)", MIDIA, "TIDAL"),
        electron!(
            "streamlabs",
            "Streamlabs Desktop (cache e logs)",
            MIDIA,
            "slobs-client"
        ),
        electron!("wire", "Wire (cache e logs)", COMUNICACAO, "Wire"),
        electron!("caprine", "Caprine (cache e logs)", COMUNICACAO, "Caprine"),
        electron!("logseq", "Logseq (cache e logs)", PRODUTIVIDADE, "Logseq"),
        electron!("typora", "Typora (cache e logs)", PRODUTIVIDADE, "Typora"),
        electron!(
            "mongodb-compass",
            "MongoDB Compass (cache e logs)",
            DESENVOLVIMENTO,
            "MongoDB Compass"
        ),
        electron!("bruno", "Bruno (cache e logs)", DESENVOLVIMENTO, "bruno"),
        electron!(
            "unity-hub",
            "Unity Hub (cache e logs)",
            DESENVOLVIMENTO,
            "UnityHub"
        ),
        electron!(
            "docker-desktop-ui",
            "Docker Desktop (cache da interface)",
            INFRA,
            "Docker Desktop"
        ),
        electron!("lens", "Lens (cache e logs)", INFRA, "Lens"),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The interface cache of Docker Desktop must never reach its disk image or volumes.
    #[test]
    fn only_cache_and_log_folders_are_listed() {
        for d in definitions() {
            assert!(d.caution.is_none(), "{} should be a plain cache", d.id);
            for r in &d.rules {
                let leaf = r.path.rsplit('/').next().unwrap_or_default().to_lowercase();
                assert!(
                    leaf.contains("cache")
                        || matches!(leaf.as_str(), "logs" | "reports" | "completed"),
                    "{}: {}",
                    d.id,
                    r.path
                );
                assert!(
                    !r.path.contains("vms") && !r.path.contains("wsl"),
                    "{}",
                    d.id
                );
            }
        }
    }
}
