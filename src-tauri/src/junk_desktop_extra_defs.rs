//! More Windows desktop apps: peripheral software, media players and servers, launchers and
//! remote-access tools. Same provenance and rules as `junk_desktop_defs`: folder locations picked
//! by hand from Winapp2.ini (<https://github.com/MoscaDotTo/Winapp2>, CC BY-SA 4.0), only whole
//! folders the app rebuilds on its own. Thumbnails, stickers, backups and databases Winapp2 lists
//! next to them are left out.

#[cfg(windows)]
use crate::junk_defs::Base;
use crate::junk_defs::JunkDef;
#[cfg(windows)]
use crate::junk_desktop_defs::{table, Row};
#[cfg(windows)]
use crate::junk_groups::*;

#[cfg(windows)]
const ROAMING: &[Row] = &[
    (
        "logitech-ghub",
        "Logitech G HUB (cache e relatórios de falha)",
        SISTEMA,
        &["G HUB/*Cache", "G HUB/Crashpad"],
    ),
    (
        "logi-options",
        "Logitech Options+ (cache)",
        SISTEMA,
        &["logioptionsplus/*Cache*"],
    ),
    (
        "steelseries-gg",
        "SteelSeries GG/Engine (cache)",
        SISTEMA,
        &["SteelSeries-Engine-*-Client/*Cache"],
    ),
    (
        "nvidia-broadcast",
        "NVIDIA Broadcast (cache e logs)",
        MIDIA,
        &["nvidia-broadcast/*Cache*", "nvidia-broadcast/logs"],
    ),
    (
        "deezer",
        "Deezer (cache e logs)",
        MIDIA,
        &["Deezer*/*Cache", "Deezer*/*logs"],
    ),
    (
        "musicbee",
        "MusicBee (cache interno)",
        MIDIA,
        &["MusicBee/InternalCache"],
    ),
    (
        "kodi",
        "Kodi (cache e pacotes de complementos baixados)",
        MIDIA,
        &["Kodi/cache", "Kodi/addons/packages"],
    ),
    (
        "stremio-server",
        "Stremio (cache de streaming)",
        MIDIA,
        &["Stremio/Stremio-Server/Stremio-Cache"],
    ),
    (
        "sumatrapdf",
        "SumatraPDF (miniaturas em cache)",
        PRODUTIVIDADE,
        &["SumatraPDF/sumatrapdfcache"],
    ),
    (
        "nextcloud-logs",
        "Nextcloud (logs)",
        PRODUTIVIDADE,
        &["Nextcloud/Logs"],
    ),
    (
        "grammarly",
        "Grammarly (cache do navegador embutido)",
        PRODUTIVIDADE,
        &[
            "Grammarly/DesktopIntegrations/WebViewUserDataFolder/EBWebView/*Cache*",
            "Grammarly/DesktopIntegrations/WebViewUserDataFolder/EBWebView/Default/*Cache*",
        ],
    ),
    (
        "oculus",
        "Meta Quest Link (cache e logs)",
        JOGOS,
        &["OculusClient/*Cache", "Oculus/Logs"],
    ),
    ("faceit", "FACEIT (cache)", JOGOS, &["FACEIT/*Cache"]),
    (
        "paradox-launcher",
        "Paradox Launcher (cache e logs)",
        JOGOS,
        &[
            "Paradox Interactive/launcher-v2/cache",
            "Paradox Launcher/Logs",
        ],
    ),
    (
        "rsi-launcher",
        "RSI Launcher / Star Citizen (cache)",
        JOGOS,
        &["rsilauncher/*Cache"],
    ),
    (
        "bluestacks-services",
        "BlueStacks (cache do launcher)",
        JOGOS,
        &["bluestacks-services/*Cache"],
    ),
];

#[cfg(windows)]
const LOCAL: &[Row] = &[
    (
        "razer-synapse",
        "Razer Synapse (cache e logs)",
        SISTEMA,
        &["Razer/*/*Cache", "Razer/*/Logs"],
    ),
    (
        "logi-plugin-service",
        "Logitech (temporários do serviço de plugins)",
        SISTEMA,
        &["Logi/LogiPluginService/Temp"],
    ),
    (
        "plex",
        "Plex (cache e logs)",
        MIDIA,
        &[
            "Plex/cache",
            "Plex/logs",
            "Plex Media Server/Cache/PhotoTranscoder",
            "Plex Media Server/Crash Reports",
            "Plex Media Server/Logs",
            "Plex Media Server/Plug-in Support/Caches",
            "Plex Media Server/Updates",
        ],
    ),
    (
        "jellyfin-player",
        "Jellyfin Media Player (cache)",
        MIDIA,
        &["Jellyfin Media Player/cache"],
    ),
    ("mpv", "mpv (cache)", MIDIA, &["mpv/cache"]),
    (
        "stremio-app",
        "Stremio (cache do aplicativo)",
        MIDIA,
        &["Smart Code LTD/Stremio/Cache"],
    ),
    (
        "calibre",
        "Calibre (cache)",
        PRODUTIVIDADE,
        &["calibre-cache"],
    ),
    (
        "snagit",
        "Snagit (logs e despejos de falha)",
        MIDIA,
        &["TechSmith/Logs", "TechSmith/Snagit/CrashDumps"],
    ),
    (
        "teamviewer",
        "TeamViewer (cache)",
        PRODUTIVIDADE,
        &["TeamViewer/*Cache"],
    ),
    (
        "line",
        "LINE (cache)",
        COMUNICACAO,
        &["LINE/Cache", "LineCall/Cache", "LineMediaPlayer/Cache"],
    ),
    (
        "amazon-games",
        "Amazon Games (logs e despejos de falha)",
        JOGOS,
        &["Amazon Games/Data/Logs", "Amazon Games/Data/Dumps"],
    ),
    (
        "bluestacks-player",
        "BlueStacks (cache do player)",
        JOGOS,
        &["HD-Player/cache"],
    ),
];

#[cfg(windows)]
pub fn definitions() -> Vec<JunkDef> {
    let mut v = table(Base::Roaming, ROAMING);
    v.extend(table(Base::Local, LOCAL));
    v
}

#[cfg(not(windows))]
pub fn definitions() -> Vec<JunkDef> {
    Vec::new()
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    /// Each folder is a cache, log, dump, temp or update download: nothing the user made.
    #[test]
    fn every_folder_is_disposable() {
        for d in definitions() {
            for r in &d.rules {
                let leaf = r.path.rsplit('/').next().unwrap_or_default().to_lowercase();
                assert!(
                    leaf.contains("cache")
                        || leaf.contains("log")
                        || matches!(
                            leaf.as_str(),
                            "crashpad"
                                | "crash reports"
                                | "crashdumps"
                                | "dumps"
                                | "temp"
                                | "updates"
                                | "packages"
                                | "phototranscoder"
                        ),
                    "{}: {}",
                    d.id,
                    r.path
                );
            }
        }
    }
}
