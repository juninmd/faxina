//! Known regenerable locations, distilled from BleachBit cleaners and Winapp2.ini.
//! Only cache folders are listed: never cookies, history, logins or profile data.
//!
//! A definition is a set of [`Rule`]s. Each rule's `path` is relative to `base` and may use
//! `*`/`?` inside a segment (`Chrome*`, `*Cache*`) like Winapp2 does. `Scope::Contents` wipes a
//! folder (the folder itself stays so the app keeps working); `Scope::Files` deletes only files
//! matching `patterns`, optionally `recurse`ing. `excludes` is the Winapp2 `ExcludeKey` equivalent.

use std::time::Duration;

#[allow(unused_imports)]
use crate::junk_groups::*;

// Each OS uses a different subset of bases.
#[allow(dead_code)]
#[derive(Debug, Clone, Copy)]
pub enum Base {
    Home,
    Local,
    Roaming,
    Cache,
    Temp,
    /// `%SystemRoot%\Temp`, separate from the current user's process temp directory.
    WindowsTemp,
    /// `%SystemRoot%`: setup, update and servicing leftovers that live outside `Temp`.
    Windows,
    /// `%ProgramData%`: installer and update caches shared by every account.
    ProgramData,
    /// The root of the system drive, derived from `%SystemRoot%`.
    SystemDrive,
    /// Steam install and library roots discovered from the current user's Steam config.
    #[cfg(windows)]
    SteamLibraries,
    /// `~/.config` on Linux, `Application Support` on macOS, Roaming on Windows (Electron's home).
    Config,
    NodeProjects,
    RustProjects,
    PythonProjects,
    /// Project roots found by a manifest file, on every mounted volume.
    Marked(crate::junk_projects::Marker),
    /// Model stores (Ollama, Hugging Face, plain GGUF/safetensors folders) found on every volume.
    ModelStores,
    /// Cargo target directories (`CARGO_TARGET_DIR`) found on every volume.
    BuildCaches,
    /// Package-manager stores (pnpm, Yarn, npm) found on every volume.
    PackageStores,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scope {
    /// Remove every entry inside the directory (files and subdirectories); the directory stays.
    Contents,
    /// Remove only files whose name matches `patterns`; directories are never removed.
    Files,
}

#[derive(Clone, Copy)]
pub struct Rule {
    pub path: &'static str,
    pub scope: Scope,
    pub patterns: &'static [&'static str],
    pub recurse: bool,
    pub excludes: &'static [&'static str],
}

/// Wipes the contents of one directory.
pub const fn whole(path: &'static str) -> Rule {
    Rule {
        path,
        scope: Scope::Contents,
        patterns: &[],
        recurse: false,
        excludes: &[],
    }
}

/// Deletes only files matching `patterns` (Winapp2 `FileKey=path|pattern|RECURSE`).
#[cfg_attr(not(windows), allow(dead_code))]
pub const fn matching(
    path: &'static str,
    patterns: &'static [&'static str],
    recurse: bool,
) -> Rule {
    Rule {
        path,
        scope: Scope::Files,
        patterns,
        recurse,
        excludes: &[],
    }
}

/// Preserves entries whose name matches `excludes` (Winapp2 `ExcludeKey`).
#[allow(dead_code)]
pub const fn excluding(mut rule: Rule, excludes: &'static [&'static str]) -> Rule {
    rule.excludes = excludes;
    rule
}

pub struct JunkDef {
    pub id: &'static str,
    pub label: &'static str,
    pub group: &'static str,
    pub base: Base,
    pub rules: Vec<Rule>,
    pub min_age: Duration,
    /// Opt-in: the UI leaves it unticked and shows this warning. User-chosen downloads and
    /// anything slow or costly to get back live here, never in the one-click clean.
    pub caution: Option<&'static str>,
    /// Lower-case process names (without `.exe`) that keep these files open. While one runs the
    /// cleanup is refused for this definition: wiping a live profile corrupts it.
    pub procs: &'static [&'static str],
}

pub(crate) const DAY: Duration = Duration::from_secs(24 * 3600);
const NOW: Duration = Duration::ZERO;

pub(crate) fn def(
    id: &'static str,
    label: &'static str,
    group: &'static str,
    base: Base,
    rules: Vec<Rule>,
) -> JunkDef {
    JunkDef {
        id,
        label,
        group,
        base,
        rules,
        min_age: NOW,
        caution: None,
        procs: &[],
    }
}

/// Names the processes that must be closed before this definition can be cleaned.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn needs_closed(def: JunkDef, procs: &'static [&'static str]) -> JunkDef {
    JunkDef { procs, ..def }
}

/// Marks a definition as opt-in with the warning the user sees before ticking it.
pub(crate) fn opt_in(def: JunkDef, caution: &'static str) -> JunkDef {
    JunkDef {
        caution: Some(caution),
        ..def
    }
}

/// A definition that wipes the contents of every listed folder.
pub(crate) fn caches(
    id: &'static str,
    label: &'static str,
    group: &'static str,
    base: Base,
    paths: &[&'static str],
) -> JunkDef {
    def(
        id,
        label,
        group,
        base,
        paths.iter().copied().map(whole).collect(),
    )
}

/// Caches every Chromium-family browser keeps next to its profiles. `root` is the browser data
/// folder (the parent of `User Data`); `*Cache*` catches Cache, Code Cache, GPUCache, Media Cache
/// and the top-level GrShaderCache/ShaderCache/DawnCache that Faxina used to miss.
#[cfg(windows)]
macro_rules! chromium_caches {
    ($name:ident, $root:literal) => {
        const $name: &[Rule] = &[
            whole(concat!($root, "/User Data/*Cache*")),
            whole(concat!($root, "/User Data/*/*Cache*")),
            whole(concat!($root, "/User Data/*/Service Worker/CacheStorage")),
            whole(concat!($root, "/User Data/*/Service Worker/ScriptCache")),
            whole(concat!($root, "/User Data/*/blob_storage")),
            whole(concat!($root, "/User Data/*/Shared Dictionary/cache")),
            whole(concat!($root, "/User Data/Crashpad")),
            whole(concat!($root, "/User Data/*/Crashpad")),
        ];
    };
}

#[cfg(windows)]
pub(crate) use chromium_caches;

#[cfg(windows)]
chromium_caches!(CHROME_CACHES, "Google/Chrome*");
#[cfg(windows)]
chromium_caches!(EDGE_CACHES, "Microsoft/Edge*");
#[cfg(windows)]
chromium_caches!(BRAVE_CACHES, "BraveSoftware/Brave-*");
#[cfg(windows)]
chromium_caches!(VIVALDI_CACHES, "Vivaldi");
#[cfg(windows)]
chromium_caches!(CHROMIUM_CACHES, "Chromium");
#[cfg(windows)]
chromium_caches!(YANDEX_CACHES, "Yandex/YandexBrowser");
#[cfg(windows)]
chromium_caches!(COMET_CACHES, "Perplexity/Comet");
#[cfg(windows)]
chromium_caches!(THORIUM_CACHES, "Thorium");

/// Opera keeps its profile directly under `Opera Software/Opera*` (no `User Data` level).
#[cfg(windows)]
const OPERA_CACHES: &[Rule] = &[
    whole("Opera Software/Opera*/*Cache*"),
    whole("Opera Software/Opera*/Service Worker/CacheStorage"),
    whole("Opera Software/Opera*/Service Worker/ScriptCache"),
    whole("Opera Software/Opera*/blob_storage"),
    whole("Opera Software/Opera*/Shared Dictionary/cache"),
];

fn common() -> Vec<JunkDef> {
    let mut v = vec![
        def(
            "bun",
            "Bun (cache de pacotes)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".bun/install/cache")],
        ),
        def(
            "cargo",
            "Cargo (tarballs do registry)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".cargo/registry/cache")],
        ),
        def(
            "gradle",
            "Gradle (caches)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".gradle/caches"), whole(".gradle/wrapper/dists")],
        ),
        def(
            "rustup",
            "Rustup (downloads e temporários)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".rustup/downloads"), whole(".rustup/tmp")],
        ),
        def(
            "maven",
            "Maven (repositório local)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".m2/repository")],
        ),
        def(
            "nuget-home",
            "NuGet (pacotes baixados)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".nuget/packages")],
        ),
        def(
            "gomodcache",
            "Go (cache de módulos)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole("go/pkg/mod")],
        ),
        def(
            "pnpm-store",
            "pnpm (store de pacotes)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".local/share/pnpm/store"), whole(".pnpm-store")],
        ),
    ];
    v.extend(crate::junk_tools_defs::definitions());
    v.extend(crate::junk_ai_defs::definitions());
    v.extend(crate::junk_native_defs::definitions());
    v.extend(crate::junk_apps_defs::definitions());
    v.extend(crate::junk_desktop_defs::definitions());
    v.extend(crate::junk_desktop_extra_defs::definitions());
    v.extend(crate::junk_browsers_defs::definitions());
    v.extend(crate::junk_electron_defs::definitions());
    v.extend(crate::junk_leftovers_defs::definitions());
    v.extend(crate::junk_optin_defs::definitions());
    v.push(caches(
        "project-node-caches",
        "Caches Node nas unidades",
        DESENVOLVIMENTO,
        Base::NodeProjects,
        &[".next/cache", ".angular/cache", ".parcel-cache", ".turbo"],
    ));
    v.push(caches(
        "project-python-caches",
        "Caches Python nas unidades",
        DESENVOLVIMENTO,
        Base::PythonProjects,
        &["__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache"],
    ));
    v
}

/// Microsoft Store / UWP apps: application cache and temp state, plus logs only.
#[cfg_attr(not(windows), allow(dead_code))]
fn uwp_rules() -> Vec<Rule> {
    vec![
        whole("Packages/*/AC/INetCache"),
        whole("Packages/*/AC/Temp"),
        whole("Packages/*/TempState"),
        matching("Packages/*/Settings", &["*.log", "*.log.*"], false),
        matching(
            "Packages/*/SystemAppData/Helium",
            &["*.log", "*.log.*"],
            false,
        ),
    ]
}

#[cfg(windows)]
pub fn definitions() -> Vec<JunkDef> {
    let mut v = vec![
        // Files touched in the last day may belong to a running installer.
        JunkDef {
            min_age: DAY,
            ..def(
                "temp",
                "Arquivos temporários",
                SISTEMA,
                Base::Temp,
                // `ai-temp` lists these under its own label.
                vec![excluding(whole(""), &["torchinductor_*", "tfhub_modules"])],
            )
        },
        def(
            "inetcache",
            "Cache da Internet do Windows",
            SISTEMA,
            Base::Local,
            vec![whole("Microsoft/Windows/INetCache")],
        ),
        def(
            "wincaches",
            "Caches do shell e do Windows",
            SISTEMA,
            Base::Local,
            vec![
                whole("Microsoft/Windows/Caches"),
                whole("Microsoft/Terminal Server Client/Cache"),
            ],
        ),
        def(
            "crashdumps",
            "Despejos de falhas",
            SISTEMA,
            Base::Local,
            vec![whole("CrashDumps")],
        ),
        def(
            "wer",
            "Relatórios de erro do Windows",
            SISTEMA,
            Base::Local,
            vec![
                whole("Microsoft/Windows/WER/ReportArchive"),
                whole("Microsoft/Windows/WER/ReportQueue"),
                whole("Microsoft/Windows/WER/Temp"),
            ],
        ),
        def(
            "cryptnet",
            "Cache de revogação de certificados (Cryptnet)",
            SISTEMA,
            Base::Local,
            vec![whole("Microsoft/CryptnetUrlCache")],
        ),
        def(
            "fontcache",
            "Cache de fontes do Windows",
            SISTEMA,
            Base::Local,
            vec![whole("Microsoft/Windows/FontCache")],
        ),
        def(
            "shaders",
            "Cache de shaders (DirectX/GPU)",
            SISTEMA,
            Base::Local,
            vec![
                whole("D3DSCache"),
                whole("NVIDIA/DXCache"),
                whole("NVIDIA/GLCache"),
                whole("AMD/DxCache"),
                whole("AMD/DxcCache"),
                whole("AMD/GLCache"),
                whole("Intel/D3DSCache"),
                whole("Intel/ShaderCache"),
                whole("NVIDIA Corporation/NV_Cache"),
            ],
        ),
        def(
            "uwp",
            "Apps da Microsoft Store (cache)",
            SISTEMA,
            Base::Local,
            uwp_rules(),
        ),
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
        def(
            "npm",
            "npm",
            DESENVOLVIMENTO,
            Base::Local,
            vec![whole("npm-cache/_cacache")],
        ),
        def(
            "yarn",
            "Yarn",
            DESENVOLVIMENTO,
            Base::Local,
            vec![whole("Yarn/Cache")],
        ),
        def(
            "pip",
            "pip",
            DESENVOLVIMENTO,
            Base::Local,
            vec![whole("pip/cache")],
        ),
        def(
            "gobuild",
            "Go (build cache)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![whole("go-build")],
        ),
        def(
            "pnpm-local",
            "pnpm (store)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![whole("pnpm/store"), whole("pnpm-store")],
        ),
        def(
            "nuget",
            "NuGet (http cache)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![whole("NuGet/v3-cache")],
        ),
        def(
            "winget-logs",
            "WinGet (logs de instalação)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![whole("Microsoft/WinGet/Logs")],
        ),
        def(
            "cpptools-ipch",
            "VS Code C/C++ (cabeçalhos pré-compilados)",
            EDITORES,
            Base::Local,
            vec![whole("Microsoft/vscode-cpptools/ipch")],
        ),
        def(
            "unreal-derived",
            "Unreal Engine (cache derivado)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![whole("UnrealEngine/Common/DerivedDataCache")],
        ),
        def(
            "dotnet-templates",
            "dotnet new (cache de modelos)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".templateengine")],
        ),
        caches(
            "win-dev-extras",
            "Android SDK, NuGet, Dart, Playwright e Corepack (cache)",
            DESENVOLVIMENTO,
            Base::Local,
            &[
                "Android/Sdk/.temp",
                "Android/Sdk/temp",
                "Android/Sdk/cache",
                "NuGet/plugins-cache",
                "NuGet/Scratch",
                ".dartServer",
                "ms-playwright-go",
                "ms-playwright-mcp",
                "selenium",
                "node/corepack",
                "npm/cache",
                "pyenv/pyenv-win/install_cache",
            ],
        ),
        caches(
            "win-home-tool-caches",
            "ruff, mypy, Selenium, Corepack e Hex (cache)",
            DESENVOLVIMENTO,
            Base::Home,
            &[
                ".cache/ruff",
                ".cache/mypy",
                ".cache/selenium",
                ".cache/node/corepack",
                ".pyenv/pyenv-win/install_cache",
                ".hex/cache",
            ],
        ),
    ];
    v.extend(common());
    v
}

#[cfg(target_os = "macos")]
pub fn definitions() -> Vec<JunkDef> {
    let mut v = vec![
        def(
            "caches",
            "Caches de apps (~/Library/Caches)",
            SISTEMA,
            Base::Cache,
            vec![whole("")],
        ),
        def(
            "logs",
            "Logs e relatórios de falha",
            SISTEMA,
            Base::Home,
            vec![whole("Library/Logs")],
        ),
        def(
            "xcode",
            "Xcode DerivedData",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole("Library/Developer/Xcode/DerivedData")],
        ),
        def(
            "npm",
            "npm",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".npm/_cacache")],
        ),
    ];
    v.extend(common());
    v
}

#[cfg(all(unix, not(target_os = "macos")))]
pub fn definitions() -> Vec<JunkDef> {
    let mut v = vec![
        def(
            "xdgcache",
            "Caches de apps (~/.cache)",
            SISTEMA,
            Base::Cache,
            // Model weights are opt-in (see junk_ai_defs / junk_tools_defs), never wiped here.
            vec![excluding(
                whole(""),
                &["huggingface", "torch", "whisper", "lm-studio"],
            )],
        ),
        def(
            "npm",
            "npm",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".npm/_cacache")],
        ),
    ];
    v.extend(common());
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_unique_and_every_def_has_a_rule() {
        let defs = definitions();
        let mut ids: Vec<_> = defs.iter().map(|d| d.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), defs.len());
        assert!(defs.iter().all(|d| !d.rules.is_empty()));
    }

    /// `~/.cache` is wiped whole on Linux, so every weight folder in it must be kept by that rule
    /// and offered by an opt-in definition instead.
    #[cfg(all(unix, not(target_os = "macos")))]
    #[test]
    fn linux_cache_keeps_model_weights_for_their_opt_in_defs() {
        let defs = definitions();
        let xdg = defs.iter().find(|d| d.id == "xdgcache").expect("xdgcache");
        for weights in ["huggingface", "torch", "whisper", "lm-studio"] {
            assert!(
                xdg.rules.iter().any(|r| r.excludes.contains(&weights)),
                "xdgcache would wipe {weights}"
            );
        }
        for id in ["ml-models", "ai-datasets", "lmstudio-legacy"] {
            let d = defs
                .iter()
                .find(|d| d.id == id)
                .unwrap_or_else(|| panic!("{id} missing"));
            assert!(d.caution.is_some(), "{id} must be opt-in");
        }
    }

    #[test]
    fn opt_in_defs_carry_a_warning() {
        let defs = definitions();
        let warned: Vec<_> = defs.iter().filter(|d| d.caution.is_some()).collect();
        assert!(warned.len() >= 8, "opt-in list went missing");
        assert!(warned
            .iter()
            .all(|d| d.caution.is_some_and(|c| c.len() > 20)));
        // The auto-selected ones stay free of user-chosen downloads.
        assert!(defs
            .iter()
            .filter(|d| d.caution.is_none())
            .all(|d| !matches!(
                d.id,
                "ollama-models"
                    | "llama-cache"
                    | "lmstudio-models"
                    | "lmstudio-legacy"
                    | "gpt4all-models"
                    | "model-stores"
                    | "ai-weights"
            )));
    }

    #[test]
    fn no_profile_data_is_targeted() {
        // A test scans the definitions for these words: privacy data is never a "cache".
        const FORBIDDEN: &[&str] = &[
            "cookie",
            "login",
            "logins",
            "history",
            "bookmark",
            "session",
            "password",
            "credential",
            "token",
            "signon",
            "autofill",
            "web data",
            "key3.db",
            "key4.db",
        ];
        // Saved chats of AI agent CLIs: their folders hold transcripts, not caches.
        const CHAT_STORES: &[&str] = &[".gemini/tmp"];
        let bad = |s: &str| FORBIDDEN.iter().any(|w| s.to_lowercase().contains(w));
        for d in definitions() {
            for r in &d.rules {
                assert!(!bad(r.path), "{}: {}", d.id, r.path);
                assert!(
                    !CHAT_STORES.iter().any(|c| r.path.contains(c)),
                    "{}: {}",
                    d.id,
                    r.path
                );
                for p in r.patterns {
                    assert!(!bad(p), "{}: {}", d.id, p);
                }
                for e in r.excludes {
                    assert!(!bad(e), "{}: {}", d.id, e);
                }
            }
        }
    }

    #[test]
    fn service_workers_and_file_system_keep_their_data() {
        // Service Worker also holds registrations and File System holds web app data; only the
        // CacheStorage and ScriptCache subfolders are regenerable.
        for d in definitions() {
            for r in &d.rules {
                assert!(!r.path.contains("File System"), "{}: {}", d.id, r.path);
                if r.path.contains("Service Worker") {
                    assert!(
                        r.path.ends_with("/CacheStorage") || r.path.ends_with("/ScriptCache"),
                        "{}: {}",
                        d.id,
                        r.path
                    );
                }
            }
        }
    }

    #[test]
    fn every_definition_names_a_known_group() {
        for d in definitions() {
            assert!(
                crate::junk_groups::ORDER.contains(&d.group),
                "{}: unknown group {:?}",
                d.id,
                d.group
            );
        }
    }

    /// Manual smoke: prints the catalog by category, the way the review orders it.
    #[test]
    #[ignore = "prints the catalog; run with --ignored --nocapture"]
    fn catalog_by_group() {
        let defs = definitions();
        for group in crate::junk_groups::ORDER {
            let members: Vec<_> = defs.iter().filter(|d| d.group == *group).collect();
            println!("\n{group} ({} itens)", members.len());
            for d in members {
                println!(
                    "  {} [{}]{}",
                    d.label,
                    d.rules.len(),
                    if d.caution.is_some() {
                        " · opt-in"
                    } else {
                        ""
                    }
                );
            }
        }
    }

    /// The review only reads well when every category has something to show on Windows.
    #[cfg(windows)]
    #[test]
    fn every_group_has_at_least_one_definition() {
        let defs = definitions();
        for group in crate::junk_groups::ORDER {
            assert!(
                defs.iter().any(|d| d.group == *group),
                "category {group:?} has no definition"
            );
        }
    }

    /// AC also holds per-app cookies and browsing history, so a Store package rule must name
    /// a cache subfolder; wiping `AC` itself would delete that data too.
    #[test]
    fn uwp_rules_never_wipe_a_whole_appcontainer() {
        for r in uwp_rules() {
            let segs: Vec<&str> = r.path.split('/').collect();
            if segs.first() == Some(&"Packages") && segs.get(2) == Some(&"AC") {
                assert!(segs.len() > 3, "{} wipes the whole AppContainer", r.path);
            }
        }
    }

    #[test]
    fn file_rules_are_well_formed() {
        for d in definitions() {
            for r in &d.rules {
                match r.scope {
                    Scope::Files => {
                        assert!(
                            !r.patterns.is_empty(),
                            "{}: {} has no pattern",
                            d.id,
                            r.path
                        );
                        for p in r.patterns {
                            assert!(!p.contains('/') && !p.contains('\\'), "{}: {p}", d.id);
                        }
                    }
                    Scope::Contents => assert!(r.patterns.is_empty(), "{}: {}", d.id, r.path),
                }
            }
        }
    }

    /// Folder targets of each definition whose base has a fixed path, resolved without touching
    /// disk. Bases found at scan time (projects, model stores, build caches) have none.
    fn folder_targets(defs: &[JunkDef]) -> Vec<(&'static str, std::path::PathBuf, Rule)> {
        defs.iter()
            .flat_map(|d| {
                let base = crate::junk::base_dir(d.base);
                d.rules.iter().filter_map(move |r| {
                    let base = base.as_ref()?;
                    let path = r
                        .path
                        .split('/')
                        .filter(|s| !s.is_empty())
                        .fold(base.clone(), |p, s| p.join(s));
                    Some((d.id, path, *r))
                })
            })
            .collect()
    }

    /// Describes each target that sits inside another definition's whole-folder target.
    fn overlapping_folders(targets: &[(&'static str, std::path::PathBuf, Rule)]) -> Vec<String> {
        targets
            .iter()
            .filter(|(_, _, rule)| rule.scope == Scope::Contents)
            .flat_map(move |(wide_id, wide, rule)| {
                targets
                    .iter()
                    .filter(move |(id, path, _)| {
                        id != wide_id && path.starts_with(wide) && !excluded_by(rule, wide, path)
                    })
                    .map(move |(id, path, _)| {
                        format!(
                            "{id} ({}) is inside {wide_id} ({})",
                            path.display(),
                            wide.display()
                        )
                    })
            })
            .collect()
    }

    /// An entry the wide rule excludes is left to the narrower definition.
    fn excluded_by(rule: &Rule, wide: &std::path::Path, path: &std::path::Path) -> bool {
        let first = path.strip_prefix(wide).ok().and_then(|r| r.iter().next());
        first.and_then(|c| c.to_str()).is_some_and(|n| {
            rule.excludes
                .iter()
                .any(|e| crate::junk::glob_match(e, n, true))
        })
    }

    #[test]
    fn no_folder_is_listed_by_two_definitions() {
        // The scan counts the bytes twice, and the second clean then fails on the changed folder.
        let found = overlapping_folders(&folder_targets(&definitions()));
        assert!(found.is_empty(), "folders listed twice: {found:#?}");
    }

    #[test]
    fn the_overlap_check_flags_a_folder_inside_a_whole_folder() {
        let defs = [
            caches("wide", "Tudo", SISTEMA, Base::Home, &[".cache"]),
            caches("narrow", "uv", DESENVOLVIMENTO, Base::Home, &[".cache/uv"]),
        ];
        assert_eq!(overlapping_folders(&folder_targets(&defs)).len(), 1);
    }

    #[test]
    fn a_folder_the_wide_rule_excludes_is_not_an_overlap() {
        let defs = [
            def(
                "wide",
                "Tudo",
                SISTEMA,
                Base::Home,
                vec![excluding(whole(".cache"), &["u*"])],
            ),
            caches("narrow", "uv", DESENVOLVIMENTO, Base::Home, &[".cache/uv"]),
        ];
        assert!(overlapping_folders(&folder_targets(&defs)).is_empty());
    }
}
