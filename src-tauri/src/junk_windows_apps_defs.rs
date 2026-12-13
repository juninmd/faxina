//! Windows browsers and desktop apps whose caches sit under the user's profile. Browsers are
//! refused while they run (`needs_closed`).

use crate::junk_defs::{chromium_caches, def, matching, needs_closed, whole, Base, JunkDef, Rule};
use crate::junk_groups::*;

chromium_caches!(CHROME_CACHES, "Google/Chrome*");
chromium_caches!(EDGE_CACHES, "Microsoft/Edge*");
chromium_caches!(BRAVE_CACHES, "BraveSoftware/Brave-*");
chromium_caches!(VIVALDI_CACHES, "Vivaldi");
chromium_caches!(CHROMIUM_CACHES, "Chromium");
chromium_caches!(YANDEX_CACHES, "Yandex/YandexBrowser");
chromium_caches!(COMET_CACHES, "Perplexity/Comet");
chromium_caches!(THORIUM_CACHES, "Thorium");

/// Opera keeps its profile directly under `Opera Software/Opera*` (no `User Data` level).
const OPERA_CACHES: &[Rule] = &[
    whole("Opera Software/Opera*/*Cache*"),
    whole("Opera Software/Opera*/Service Worker/CacheStorage"),
    whole("Opera Software/Opera*/Service Worker/ScriptCache"),
    whole("Opera Software/Opera*/blob_storage"),
    whole("Opera Software/Opera*/Shared Dictionary/cache"),
];

pub fn definitions() -> Vec<JunkDef> {
    vec![
        needs_closed(
            def(
                "chrome",
                "Google Chrome",
                NAVEGADORES,
                Base::Local,
                CHROME_CACHES.to_vec(),
            ),
            &["chrome"],
        ),
        needs_closed(
            def(
                "edge",
                "Microsoft Edge",
                NAVEGADORES,
                Base::Local,
                EDGE_CACHES.to_vec(),
            ),
            &["msedge"],
        ),
        needs_closed(
            def(
                "brave",
                "Brave",
                NAVEGADORES,
                Base::Local,
                BRAVE_CACHES.to_vec(),
            ),
            &["brave"],
        ),
        needs_closed(
            def(
                "vivaldi",
                "Vivaldi",
                NAVEGADORES,
                Base::Local,
                VIVALDI_CACHES.to_vec(),
            ),
            &["vivaldi"],
        ),
        def(
            "chromium",
            "Chromium",
            NAVEGADORES,
            Base::Local,
            CHROMIUM_CACHES.to_vec(),
        ),
        def(
            "yandex",
            "Yandex Browser",
            NAVEGADORES,
            Base::Local,
            YANDEX_CACHES.to_vec(),
        ),
        def(
            "comet",
            "Comet (Perplexity)",
            NAVEGADORES,
            Base::Local,
            COMET_CACHES.to_vec(),
        ),
        def(
            "thorium",
            "Thorium",
            NAVEGADORES,
            Base::Local,
            THORIUM_CACHES.to_vec(),
        ),
        def(
            "opera",
            "Opera",
            NAVEGADORES,
            Base::Roaming,
            OPERA_CACHES.to_vec(),
        ),
        def(
            "opera-local",
            "Opera",
            NAVEGADORES,
            Base::Local,
            OPERA_CACHES.to_vec(),
        ),
        def(
            "firefox",
            "Firefox",
            NAVEGADORES,
            Base::Local,
            vec![
                whole("Mozilla/Firefox/Profiles/*/*cache*"),
                whole("Mozilla/Firefox/Profiles/*/thumbnails"),
                whole("Mozilla/Firefox/Profiles/*/storage/temporary"),
                matching("Mozilla/Firefox/Profiles/*", &["*.corrupt"], true),
            ],
        ),
        def(
            "firefox-crashes",
            "Firefox (relatórios de falha)",
            NAVEGADORES,
            Base::Roaming,
            vec![
                whole("Mozilla/Firefox/Crash Reports"),
                whole("Mozilla/Firefox/Profiles/*/crashes"),
                whole("Mozilla/Firefox/Profiles/*/minidumps"),
            ],
        ),
        def(
            "librewolf",
            "LibreWolf",
            NAVEGADORES,
            Base::Local,
            vec![whole("LibreWolf/Profiles/*/*cache*")],
        ),
        def(
            "waterfox",
            "Waterfox",
            NAVEGADORES,
            Base::Local,
            vec![whole("Waterfox/Profiles/*/*cache*")],
        ),
        def(
            "thunderbird",
            "Thunderbird",
            NAVEGADORES,
            Base::Local,
            vec![whole("Thunderbird/Profiles/*/*cache*")],
        ),
        def(
            "thunderbird-crashes",
            "Thunderbird (relatórios de falha)",
            NAVEGADORES,
            Base::Roaming,
            vec![
                whole("Thunderbird/Crash Reports"),
                whole("Thunderbird/Profiles/*/crashes"),
            ],
        ),
        def(
            "vscode",
            "VS Code (cache e logs)",
            EDITORES,
            Base::Roaming,
            vec![
                whole("Code/Cache"),
                whole("Code/CachedData"),
                whole("Code/Code Cache"),
                whole("Code/logs"),
                whole("Code/CachedExtensionVSIXs"),
                whole("Code/GPUCache"),
                whole("Code/DawnGraphiteCache"),
                whole("Code/DawnWebGPUCache"),
            ],
        ),
        def(
            "discord",
            "Discord",
            COMUNICACAO,
            Base::Roaming,
            vec![
                whole("discord/Cache"),
                whole("discord/Code Cache"),
                whole("discord/GPUCache"),
                whole("discord/Service Worker/CacheStorage"),
                whole("discord/Service Worker/ScriptCache"),
            ],
        ),
        def(
            "slack",
            "Slack",
            COMUNICACAO,
            Base::Roaming,
            vec![
                whole("Slack/Cache"),
                whole("Slack/Code Cache"),
                whole("Slack/GPUCache"),
                whole("Slack/Service Worker/CacheStorage"),
                whole("Slack/Service Worker/ScriptCache"),
                whole("Slack/logs"),
            ],
        ),
        def(
            "spotify",
            "Spotify",
            MIDIA,
            Base::Local,
            vec![whole("Spotify/Data")],
        ),
    ]
}
