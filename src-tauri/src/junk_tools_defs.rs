//! Package-manager, toolchain and creative-app caches beyond the core list in `junk_defs`.
//! Everything here is re-downloaded or re-generated on demand; none of it is user data.

use crate::junk_defs::caches;
#[cfg(windows)]
use crate::junk_defs::needs_closed;
use crate::junk_defs::{def, opt_in, whole, Base, JunkDef};
#[allow(unused_imports)]
use crate::junk_groups::*;

pub fn definitions() -> Vec<JunkDef> {
    let v = vec![
        def(
            "cargo-src",
            "Cargo (fontes extraídos e repositórios git)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![
                whole(".cargo/registry/src"),
                whole(".cargo/git/checkouts"),
                whole(".cargo/git/db"),
            ],
        ),
        def(
            "ivy",
            "Ivy (cache de dependências JVM)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".ivy2/cache")],
        ),
        def(
            "node-gyp-home",
            "node-gyp (headers do Node)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".node-gyp")],
        ),
        def(
            "pub-home",
            "Dart/Flutter (cache de pacotes)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![
                whole(".pub-cache/hosted"),
                whole(".pub-cache/git"),
                whole(".pub-cache/_temp"),
            ],
        ),
        opt_in(
            caches(
                "home-node-modules",
                "Dependências Node soltas na pasta pessoal",
                DESENVOLVIMENTO,
                Base::Home,
                &["node_modules"],
            ),
            "Se esta pasta não pertence a um projeto (sem package.json ao lado), são dependências instaladas. Rode npm/pnpm install de novo; alterações feitas dentro dela se perdem.",
        ),
        // Weights are opt-in on every OS; on Linux the Linux `xdgcache` rule excludes this folder.
        opt_in(
            def(
                "ml-models",
                "Modelos de IA baixados (Hugging Face, PyTorch)",
                IA,
                Base::Home,
                vec![whole(".cache/huggingface/hub"), whole(".cache/torch")],
            ),
            "São pesos baixados de repositórios públicos. Voltam a ser baixados quando você usar, o que pode consumir horas e muitos gigabytes.",
        ),
    ];
    // Only the OS-specific lists mutate it, so Linux would warn on a plain `let mut`.
    #[cfg(any(windows, target_os = "macos"))]
    let mut v = v;
    #[cfg(any(windows, target_os = "macos"))]
    v.extend(home_cache());
    #[cfg(windows)]
    v.extend(windows());
    v
}

/// `~/.cache` is where these tools write on every OS; on Linux the whole folder is already
/// offered as "Caches de apps", so listing them again would count the same bytes twice.
#[cfg(any(windows, target_os = "macos"))]
fn home_cache() -> Vec<JunkDef> {
    vec![
        def(
            "browser-binaries",
            "Navegadores de teste (Puppeteer, Prisma)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".cache/puppeteer"), whole(".cache/prisma")],
        ),
        def(
            "pre-commit",
            "pre-commit (ambientes dos hooks)",
            DESENVOLVIMENTO,
            Base::Home,
            vec![whole(".cache/pre-commit")],
        ),
        caches(
            "home-electron-cache",
            "Electron e Electron-gyp (binários baixados)",
            DESENVOLVIMENTO,
            Base::Home,
            &[".electron", ".electron-gyp"],
        ),
        caches(
            "expo-cache",
            "Expo (cache de desenvolvimento)",
            DESENVOLVIMENTO,
            Base::Home,
            &[".expo"],
        ),
        caches(
            "matplotlib-cache",
            "Matplotlib (cache de fontes)",
            DESENVOLVIMENTO,
            Base::Home,
            &[".matplotlib"],
        ),
    ]
}

#[cfg(windows)]
fn windows() -> Vec<JunkDef> {
    use crate::junk_defs::matching;
    use crate::junk_groups::{COMUNICACAO, DESENVOLVIMENTO, JOGOS, MIDIA, SISTEMA};
    vec![
        def(
            "python-tools",
            "Python (uv, Poetry, Pipenv)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![
                // uv's cache is listed by "uv-local"; Cache/virtualenvs holds the projects' environments, so only the download caches go.
                whole("pypoetry/Cache/cache"),
                whole("pypoetry/Cache/artifacts"),
                whole("pipenv/Cache"),
            ],
        ),
        def(
            "node-binaries",
            "Binários baixados (Cypress, Electron, Playwright)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![
                whole("Cypress/Cache"),
                whole("electron/Cache"),
                whole("electron-builder/Cache"),
                whole("ms-playwright"),
                whole("node-gyp/Cache"),
            ],
        ),
        def(
            "yarn-berry",
            "Yarn Berry (cache global)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![whole("Yarn/Berry/cache")],
        ),
        def(
            "jvm-tools",
            "Coursier (cache de dependências JVM)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![whole("Coursier/Cache")],
        ),
        def(
            "composer",
            "Composer (PHP)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![
                whole("Composer/files"),
                whole("Composer/repo"),
                whole("Composer/vcs"),
            ],
        ),
        def(
            "pub-local",
            "Dart/Flutter (cache de pacotes)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![
                whole("Pub/Cache/hosted"),
                whole("Pub/Cache/git"),
                whole("Pub/Cache/_temp"),
            ],
        ),
        def(
            "sccache",
            "sccache (cache de compilação)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![whole("Mozilla/sccache/cache")],
        ),
        def(
            "jetbrains",
            "JetBrains (índices, caches e logs)",
            EDITORES,
            Base::Local,
            vec![
                whole("JetBrains/*/caches"),
                whole("JetBrains/*/log"),
                whole("JetBrains/*/tmp"),
                whole("Google/AndroidStudio*/caches"),
                whole("Google/AndroidStudio*/log"),
                whole("Google/AndroidStudio*/tmp"),
            ],
        ),
        def(
            "ruff-cache",
            "Ruff (cache do linter)",
            DESENVOLVIMENTO,
            Base::Local,
            vec![whole("ruff/cache")],
        ),
        caches(
            "vite-dev-profile",
            "Vite/Electron (cache de perfil temporário)",
            SISTEMA,
            Base::Roaming,
            &[
                "temp_vite/Cache",
                "temp_vite/Code Cache",
                "temp_vite/GPUCache",
                "temp_vite/DawnCache",
                "temp_vite/blob_storage",
                "temp_vite/Shared Dictionary/cache",
            ],
        ),
        caches(
            "win-tool-downloads",
            "pip-audit, Black, Vitest, Prisma, FFmpeg, tree-sitter e Go (caches)",
            DESENVOLVIMENTO,
            Base::Local,
            &[
                "pip-audit",
                "black",
                "vitest",
                "prisma-nodejs",
                "checkpoint-nodejs",
                "js-v8flags",
                "ffmpeg-static-nodejs",
                "tree-sitter-language-pack",
                "golangci-lint",
                "frida",
                "goimports",
            ],
        ),
        caches(
            "pnpm-cache",
            "pnpm (cache de metadados)",
            DESENVOLVIMENTO,
            Base::Local,
            &["pnpm-cache"],
        ),
        opt_in(
            caches(
                "trivy-db",
                "Trivy (banco de vulnerabilidades)",
                DESENVOLVIMENTO,
                Base::Local,
                &["trivy"],
            ),
            "É o banco de vulnerabilidades baixado pelo Trivy. A próxima varredura baixa de novo.",
        ),
        def(
            "home-thumbnails",
            "Miniaturas de imagens (cache)",
            SISTEMA,
            Base::Home,
            vec![whole(".thumbnails")],
        ),
        def(
            "thumbs",
            "Miniaturas e ícones do Explorer",
            SISTEMA,
            Base::Local,
            vec![matching(
                "Microsoft/Windows/Explorer",
                &["thumbcache_*.db", "iconcache_*.db"],
                false,
            )],
        ),
        needs_closed(
            def(
                "steam-web",
                "Steam (cache da loja e da comunidade)",
                JOGOS,
                Base::Local,
                vec![
                    whole("Steam/htmlcache/Default/Cache"),
                    whole("Steam/htmlcache/Default/Code Cache"),
                    whole("Steam/htmlcache/Default/GPUCache"),
                    whole("Steam/htmlcache/Default/DawnCache"),
                    whole("Steam/htmlcache/Default/DawnGraphiteCache"),
                    whole("Steam/htmlcache/Default/DawnWebGPUCache"),
                    whole("Steam/htmlcache/Default/GrShaderCache"),
                    whole("Steam/htmlcache/Default/GraphiteDawnCache"),
                    whole("Steam/htmlcache/Default/Shared Dictionary/cache"),
                    whole("Steam/htmlcache/ShaderCache"),
                    whole("Steam/htmlcache/GrShaderCache"),
                    whole("Steam/htmlcache/GraphiteDawnCache"),
                ],
            ),
            &["steam", "steamwebhelper"],
        ),
        def(
            "cursor",
            "Cursor (cache e logs)",
            EDITORES,
            Base::Roaming,
            vec![
                whole("Cursor/Cache"),
                whole("Cursor/CachedData"),
                whole("Cursor/Code Cache"),
                whole("Cursor/GPUCache"),
                whole("Cursor/logs"),
            ],
        ),
        def(
            "teams",
            "Microsoft Teams (cache clássico)",
            COMUNICACAO,
            Base::Roaming,
            vec![
                whole("Microsoft/Teams/Cache"),
                whole("Microsoft/Teams/Code Cache"),
                whole("Microsoft/Teams/GPUCache"),
                whole("Microsoft/Teams/blob_storage"),
                whole("Microsoft/Teams/tmp"),
            ],
        ),
        def(
            "adobe-media",
            "Adobe (cache de mídia e picos de áudio)",
            MIDIA,
            Base::Roaming,
            vec![
                whole("Adobe/Common/Media Cache Files"),
                whole("Adobe/Common/Media Cache"),
                whole("Adobe/Common/Peak Files"),
            ],
        ),
    ]
}
