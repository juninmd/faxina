//! Windows definitions: the OS's own caches and logs, then browsers and apps
//! (`junk_windows_apps_defs`), then developer tools, then what every OS shares.

use crate::junk_defs::{caches, common, def, excluding, uwp_rules, whole, Base, JunkDef, DAY};
use crate::junk_groups::*;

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
    ];
    v.extend(crate::junk_windows_apps_defs::definitions());
    v.extend(dev_tools());
    v.extend(common());
    v
}

/// Package managers, SDKs and editors that keep a regenerable cache under the user's profile.
fn dev_tools() -> Vec<JunkDef> {
    vec![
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
    ]
}
