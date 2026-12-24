//! Chromium/Electron app caches, launchers and messengers. Only cache, GPU, logs and crash folders;
//! never local storage, IndexedDB or anything that could hold a login.

#[cfg(all(unix, not(target_os = "macos")))]
use crate::junk_defs::opt_in;
use crate::junk_defs::{caches, Base, JunkDef};
#[cfg(windows)]
use crate::junk_defs::{def, needs_closed, whole, Rule};
#[allow(unused_imports)]
use crate::junk_groups::*;

/// The cache folders every Electron app keeps next to its profile. `group` is the review category,
/// because the same folder layout belongs to editors, messengers and assistants alike.
macro_rules! electron {
    ($id:expr, $label:expr, $group:expr, $dir:literal) => {
        caches(
            $id,
            $label,
            $group,
            Base::Config,
            &[
                concat!($dir, "/Cache"),
                concat!($dir, "/Code Cache"),
                concat!($dir, "/GPUCache"),
                concat!($dir, "/DawnGraphiteCache"),
                concat!($dir, "/DawnWebGPUCache"),
                concat!($dir, "/DawnCache"),
                concat!($dir, "/GraphiteDawnCache"),
                concat!($dir, "/GrShaderCache"),
                concat!($dir, "/ShaderCache"),
                concat!($dir, "/GPUPersistentCache"),
                concat!($dir, "/Shared Dictionary/cache"),
                concat!($dir, "/Crashpad/reports"),
                concat!($dir, "/CachedData"),
                concat!($dir, "/CachedExtensionVSIXs"),
                concat!($dir, "/CachedProfilesData"),
                concat!($dir, "/Service Worker/CacheStorage"),
                concat!($dir, "/Service Worker/ScriptCache"),
                concat!($dir, "/Crashpad/completed"),
                concat!($dir, "/logs"),
            ],
        )
    };
}

pub(crate) use electron;

pub fn definitions() -> Vec<JunkDef> {
    let mut v = vec![
        electron!(
            "vscode-insiders",
            "VS Code Insiders (cache e logs)",
            EDITORES,
            "Code - Insiders"
        ),
        electron!("vscodium", "VSCodium (cache e logs)", EDITORES, "VSCodium"),
        electron!("windsurf", "Windsurf (cache e logs)", EDITORES, "Windsurf"),
        electron!("trae", "Trae (cache e logs)", EDITORES, "Trae"),
        electron!("kiro", "Kiro (cache e logs)", EDITORES, "Kiro"),
        electron!(
            "antigravity",
            "Antigravity (cache e logs)",
            EDITORES,
            "Antigravity"
        ),
        electron!(
            "claude-desktop",
            "Claude Desktop (cache e logs)",
            IA,
            "Claude"
        ),
        electron!(
            "lmstudio-app",
            "LM Studio (cache do aplicativo)",
            IA,
            "LM Studio"
        ),
        electron!("chatgpt", "ChatGPT (cache e logs)", IA, "ChatGPT"),
        electron!(
            "perplexity-desktop",
            "Perplexity (cache e logs)",
            IA,
            "Perplexity"
        ),
        electron!("notion", "Notion (cache e logs)", PRODUTIVIDADE, "Notion"),
        electron!(
            "postman",
            "Postman (cache e logs)",
            DESENVOLVIMENTO,
            "Postman"
        ),
        electron!(
            "obsidian",
            "Obsidian (cache do aplicativo)",
            PRODUTIVIDADE,
            "obsidian"
        ),
        electron!("figma", "Figma (cache e logs)", MIDIA, "Figma"),
        electron!(
            "insomnia",
            "Insomnia (cache e logs)",
            DESENVOLVIMENTO,
            "Insomnia"
        ),
        electron!(
            "github-desktop",
            "GitHub Desktop (cache e logs)",
            DESENVOLVIMENTO,
            "GitHub Desktop"
        ),
        electron!("element", "Element (cache e logs)", COMUNICACAO, "Element"),
        electron!(
            "mattermost",
            "Mattermost (cache e logs)",
            COMUNICACAO,
            "Mattermost"
        ),
        electron!(
            "rocket-chat",
            "Rocket.Chat (cache e logs)",
            COMUNICACAO,
            "Rocket.Chat"
        ),
    ];
    // Windows already lists these four under Roaming in `junk_defs`.
    #[cfg(not(windows))]
    v.extend([
        electron!("vscode", "VS Code (cache e logs)", EDITORES, "Code"),
        electron!("cursor", "Cursor (cache e logs)", EDITORES, "Cursor"),
        electron!("discord", "Discord (cache e logs)", COMUNICACAO, "discord"),
        electron!("slack", "Slack (cache e logs)", COMUNICACAO, "Slack"),
    ]);
    v.extend(platform());
    v
}

#[cfg(windows)]
fn platform() -> Vec<JunkDef> {
    let webview2 = needs_closed(
        def(
            "webview2-caches",
            "Apps WebView2 (cache de renderização)",
            SISTEMA,
            Base::Local,
            webview2_cache_rules(),
        ),
        &["msedgewebview2"],
    );
    let steam_shaders = needs_closed(
        caches(
            "steam-cache",
            "Steam (cache de shaders dos jogos)",
            JOGOS,
            Base::SteamLibraries,
            &["steamapps/shadercache"],
        ),
        &["steam", "steamwebhelper"],
    );
    vec![
        webview2,
        steam_shaders,
        electron!(
            "discord-canary",
            "Discord Canary (cache e logs)",
            COMUNICACAO,
            "discordcanary"
        ),
        electron!(
            "discord-ptb",
            "Discord PTB (cache e logs)",
            COMUNICACAO,
            "discordptb"
        ),
        caches(
            "epic-web",
            "Epic Games Launcher (cache web e logs)",
            JOGOS,
            Base::Local,
            &[
                "EpicGamesLauncher/Saved/webcache*",
                "EpicGamesLauncher/Saved/Logs",
            ],
        ),
        caches(
            "gog-logs",
            "GOG Galaxy (cache web e logs)",
            JOGOS,
            Base::ProgramData,
            &["GOG.com/Galaxy/logs", "GOG.com/Galaxy/webcache"],
        ),
        caches(
            "ubisoft-logs",
            "Ubisoft Connect (logs)",
            JOGOS,
            Base::Local,
            &["Ubisoft Game Launcher/logs"],
        ),
        caches(
            "rockstar-logs",
            "Rockstar Games (logs)",
            JOGOS,
            Base::Local,
            &["Rockstar Games/Social Club/logs"],
        ),
        caches(
            "telegram",
            "Telegram (cache de mídia)",
            COMUNICACAO,
            Base::Roaming,
            &[
                "Telegram Desktop/tdata/user_data/cache",
                "Telegram Desktop/tdata/user_data/media_cache",
            ],
        ),
        caches(
            "teams-new",
            "Microsoft Teams (cache do app novo)",
            COMUNICACAO,
            Base::Local,
            &[
                "Packages/MSTeams_*/LocalCache/Microsoft/MSTeams/EBWebView/Default/Cache",
                "Packages/MSTeams_*/LocalCache/Microsoft/MSTeams/EBWebView/Default/Code Cache",
                "Packages/MSTeams_*/LocalCache/Microsoft/MSTeams/EBWebView/Default/GPUCache",
            ],
        ),
        caches(
            "onedrive-logs",
            "OneDrive (logs)",
            PRODUTIVIDADE,
            Base::Local,
            &["Microsoft/OneDrive/logs"],
        ),
        caches(
            "office-telemetry",
            "Microsoft Office (logs de telemetria)",
            PRODUTIVIDADE,
            Base::Local,
            &["Microsoft/Office/OTele"],
        ),
    ]
}

#[cfg(windows)]
fn webview2_cache_rules() -> Vec<Rule> {
    macro_rules! profile_cache_rules {
        ($profile:literal) => {
            [
                whole(concat!("*/EBWebView/", $profile, "/Cache")),
                whole(concat!("*/EBWebView/", $profile, "/Code Cache")),
                whole(concat!("*/EBWebView/", $profile, "/GPUCache")),
                whole(concat!("*/EBWebView/", $profile, "/DawnCache")),
                whole(concat!("*/EBWebView/", $profile, "/DawnGraphiteCache")),
                whole(concat!("*/EBWebView/", $profile, "/DawnWebGPUCache")),
                whole(concat!("*/EBWebView/", $profile, "/GrShaderCache")),
                whole(concat!("*/EBWebView/", $profile, "/GraphiteDawnCache")),
                whole(concat!(
                    "*/EBWebView/",
                    $profile,
                    "/Shared Dictionary/cache"
                )),
            ]
        };
    }

    let mut rules = vec![
        whole("*/EBWebView/ShaderCache"),
        whole("*/EBWebView/GrShaderCache"),
        whole("*/EBWebView/GraphiteDawnCache"),
    ];
    rules.extend(profile_cache_rules!("Default"));
    rules.extend(profile_cache_rules!("Profile *"));
    rules
}

#[cfg(target_os = "macos")]
fn platform() -> Vec<JunkDef> {
    vec![
        caches(
            "steam-cache",
            "Steam (shaders e cache web)",
            JOGOS,
            Base::Local,
            &["Steam/steamapps/shadercache", "Steam/config/htmlcache"],
        ),
        caches(
            "telegram",
            "Telegram (cache de mídia)",
            COMUNICACAO,
            Base::Local,
            &[
                "Telegram Desktop/tdata/user_data/cache",
                "Telegram Desktop/tdata/user_data/media_cache",
            ],
        ),
        caches(
            "crash-reports",
            "Relatórios de falha do macOS",
            SISTEMA,
            Base::Home,
            &["Library/Application Support/CrashReporter"],
        ),
    ]
}

#[cfg(all(unix, not(target_os = "macos")))]
fn platform() -> Vec<JunkDef> {
    vec![
        caches(
            "steam-cache",
            "Steam (shaders e cache web)",
            JOGOS,
            Base::Local,
            &["Steam/steamapps/shadercache", "Steam/config/htmlcache"],
        ),
        caches(
            "telegram",
            "Telegram (cache de mídia)",
            COMUNICACAO,
            Base::Local,
            &[
                "TelegramDesktop/tdata/user_data/cache",
                "TelegramDesktop/tdata/user_data/media_cache",
            ],
        ),
        caches(
            "flatpak-snap",
            "Flatpak e Snap (caches dos apps)",
            SISTEMA,
            Base::Home,
            &[".var/app/*/cache", "snap/*/common/.cache"],
        ),
        // An app in a snap has its own `$XDG_DATA_HOME`, one per revision, so what it "moves to
        // the trash" never shows in the system trash and nothing empties it. `current` is a link
        // to a revision and is not followed, so each file counts once.
        opt_in(
            caches(
                "snap-trash",
                "Lixeiras escondidas dos Snaps (VS Code e outros)",
                SISTEMA,
                Base::Home,
                &[
                    "snap/*/*/.local/share/Trash/files",
                    "snap/*/*/.local/share/Trash/info",
                    "snap/*/*/.local/share/Trash/expunged",
                ],
            ),
            "Arquivos que você apagou dentro desses apps e que não aparecem na lixeira do sistema. Confira antes se não precisa de nenhum.",
        ),
    ]
}

#[cfg(all(test, unix, not(target_os = "macos")))]
mod tests {
    use super::*;
    use crate::junk::expand;
    use std::fs;

    #[test]
    fn snap_trash_is_opt_in_and_reads_each_revision_once() {
        let defs = platform();
        let def = defs.iter().find(|d| d.id == "snap-trash").unwrap();
        assert!(
            def.caution.is_some(),
            "the user deleted these files, not a program"
        );

        let home = tempfile::tempdir().unwrap();
        for rev in ["code/178", "code/179", "codium/12"] {
            let trash = home
                .path()
                .join("snap")
                .join(rev)
                .join(".local/share/Trash");
            fs::create_dir_all(trash.join("files")).unwrap();
            fs::create_dir_all(trash.join("info")).unwrap();
        }
        std::os::unix::fs::symlink("179", home.path().join("snap/code/current")).unwrap();

        let found: Vec<_> = def
            .rules
            .iter()
            .flat_map(|r| expand(home.path(), r.path))
            .collect();
        assert_eq!(
            found.len(),
            6,
            "three revisions, `current` not followed: {found:?}"
        );
    }
}
