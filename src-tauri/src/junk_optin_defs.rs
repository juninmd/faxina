use crate::junk_defs::{caches, def, matching, opt_in, Base, JunkDef};
#[allow(unused_imports)]
use crate::junk_groups::*;
use crate::junk_projects::Marker;
#[cfg(windows)]
use std::time::Duration;

const REBUILD: &str =
    "Será preciso recompilar os projetos. Binários e outros arquivos guardados nessas pastas serão removidos.";

const MODELS: &str = "Modelos que você baixou. Voltam a ser baixados na próxima vez que usar, o que pode levar horas.";

pub fn definitions() -> Vec<JunkDef> {
    let mut v = vec![
        opt_in(
            caches("project-node-deps", "Dependências Node nas unidades", DESENVOLVIMENTO, Base::NodeProjects, &["node_modules"]),
            "Será preciso reinstalar as dependências. Pacotes locais ou alterações dentro de node_modules podem ser perdidos.",
        ),
        opt_in(
            caches("project-rust-builds", "Compilações Rust nas unidades", DESENVOLVIMENTO, Base::RustProjects, &["target"]),
            "Será preciso recompilar os projetos. Binários e outros arquivos guardados em target serão removidos.",
        ),
        opt_in(
            caches("project-gradle-builds", "Compilações Gradle nas unidades", DESENVOLVIMENTO, Base::Marked(Marker::Gradle), &["build", ".gradle"]),
            REBUILD,
        ),
        opt_in(
            caches("project-maven-builds", "Compilações Maven nas unidades", DESENVOLVIMENTO, Base::Marked(Marker::Maven), &["target"]),
            REBUILD,
        ),
        opt_in(
            caches("project-flutter-builds", "Compilações Flutter/Dart nas unidades", DESENVOLVIMENTO, Base::Marked(Marker::Flutter), &["build", ".dart_tool"]),
            REBUILD,
        ),
        opt_in(
            caches("project-composer-deps", "Dependências PHP (vendor) nas unidades", DESENVOLVIMENTO, Base::Marked(Marker::Composer), &["vendor"]),
            "Será preciso rodar composer install de novo. Pacotes locais ou alterações dentro de vendor podem ser perdidos.",
        ),
        opt_in(
            caches("project-terraform-plugins", "Plugins Terraform (.terraform) nas unidades", INFRA, Base::Marked(Marker::Terraform), &[".terraform"]),
            "Será preciso rodar terraform init de novo. O estado local guardado em .terraform também é removido.",
        ),
        opt_in(
            caches("project-dotnet-builds", "Compilações .NET (bin/obj) nas unidades", DESENVOLVIMENTO, Base::Marked(Marker::Dotnet), &["bin", "obj"]),
            REBUILD,
        ),
        opt_in(
            caches("project-haskell-builds", "Compilações Haskell nas unidades", DESENVOLVIMENTO, Base::Marked(Marker::Haskell), &[".stack-work", "dist-newstyle"]),
            REBUILD,
        ),
        opt_in(
            caches("project-elixir-builds", "Compilações Elixir (_build) nas unidades", DESENVOLVIMENTO, Base::Marked(Marker::Elixir), &["_build"]),
            REBUILD,
        ),
        opt_in(
            caches("project-zig-builds", "Compilações Zig nas unidades", DESENVOLVIMENTO, Base::Marked(Marker::Zig), &[".zig-cache", "zig-out"]),
            REBUILD,
        ),
        opt_in(
            caches("ollama-models", "Modelos do Ollama", IA, Base::Home, &[".ollama/models"]),
            MODELS,
        ),
        opt_in(
            caches("lmstudio-models", "Modelos do LM Studio", IA, Base::Home, &[".lmstudio/models"]),
            MODELS,
        ),
        opt_in(
            def(
                "gpt4all-models",
                "Modelos do GPT4All",
                IA,
                Base::Local,
                vec![matching("nomic.ai/GPT4All", &["*.gguf", "*.bin"], false)],
            ),
            "Só os arquivos de modelo (.gguf/.bin); conversas e documentos ficam. Precisam ser baixados de novo.",
        ),
        opt_in(
            caches("android-avd", "Emuladores Android (AVDs)", DESENVOLVIMENTO, Base::Home, &[".android/avd"]),
            "Apaga os emuladores e os apps e dados instalados neles. É preciso recriá-los no Android Studio.",
        ),
        opt_in(
            caches("vagrant-boxes", "Vagrant (boxes)", INFRA, Base::Home, &[".vagrant.d/boxes"]),
            "As boxes são baixadas de novo ao subir a VM; máquinas já criadas podem deixar de iniciar.",
        ),
        opt_in(
            caches("conan-packages", "Conan (pacotes e receitas locais)", DESENVOLVIMENTO, Base::Home, &[".conan2/p", ".conan/data"]),
            "Inclui pacotes que você criou localmente com `conan create`; esses não podem ser baixados de novo.",
        ),
        opt_in(
            caches("model-stores", "Lojas de modelos nas unidades", IA, Base::ModelStores, &[""]),
            "Apaga os modelos baixados (GGUF, safetensors, ONNX) das pastas de modelos encontradas nas unidades. Eles voltam a ser baixados quando você usar; pesos treinados localmente não têm outra cópia.",
        ),
        opt_in(
            caches("cargo-build-caches", "Caches de build do Cargo nas unidades", DESENVOLVIMENTO, Base::BuildCaches, &[""]),
            "Apaga caches de compilação do Cargo (CARGO_TARGET_DIR) encontrados nas unidades. Os projetos continuam intactos, mas será preciso recompilar tudo, o que pode levar horas.",
        ),
        opt_in(
            caches("package-stores", "Stores de pacotes nas unidades (pnpm, Yarn, npm)", DESENVOLVIMENTO, Base::PackageStores, &[""]),
            "Apaga stores globais de pacotes. As dependências voltam a ser baixadas; node_modules ligados ao store podem precisar ser reinstalados.",
        ),
    ];
    v.extend(platform());
    v
}

#[cfg(windows)]
fn platform() -> Vec<JunkDef> {
    use crate::junk_groups::{INSTALADORES, SISTEMA};

    let windows_temp = opt_in(
        caches("windows-temp", "Temporários do Windows", SISTEMA, Base::WindowsTemp, &[""]),
        "Arquivos temporários do sistema. Itens com menos de um dia são preservados; alguns arquivos em uso ou sem permissão podem permanecer.",
    );
    let windows_temp = JunkDef {
        min_age: Duration::from_secs(24 * 60 * 60),
        ..windows_temp
    };

    let amd_installer = opt_in(
        caches(
            "amd-installer-files",
            "Pacotes de driver extraídos (AMD)",
            INSTALADORES,
            Base::SystemDrive,
            &["AMD"],
        ),
        "Arquivos extraídos para instalar ou recuperar drivers AMD. Limpe só depois de concluir a instalação e reiniciar; será preciso baixar o pacote novamente para reparar ou reinstalar.",
    );
    let amd_installer = JunkDef {
        min_age: Duration::from_secs(7 * 24 * 60 * 60),
        ..amd_installer
    };

    vec![
        windows_temp,
        amd_installer,
        opt_in(
            caches("squirrel-installers", "Instaladores Squirrel (temporários)", INSTALADORES, Base::Local, &["SquirrelTemp"]),
            "Restos dos instaladores Squirrel usados por muitos aplicativos Electron. Só voltam a ser baixados se você reinstalar ou atualizar esses aplicativos.",
        ),
        opt_in(
            caches("android-images", "Imagens de sistema do Android SDK", DESENVOLVIMENTO, Base::Local, &["Android/Sdk/system-images"]),
            "Cada imagem tem GBs e precisa ser baixada de novo pelo SDK Manager para criar emuladores.",
        ),
        opt_in(
            def(
                "docker-disk",
                "Disco do Docker Desktop (WSL)",
                INFRA,
                Base::Local,
                vec![matching("Docker/wsl", &["docker_data.vhdx", "ext4.vhdx"], true)],
            ),
            "APAGA todas as imagens, containers e VOLUMES (bancos de dados incluídos) do Docker. Feche o Docker antes; não há como recuperar os volumes. Para só devolver o espaço vazio sem apagar nada, use Compactar em Discos virtuais.",
        ),
        opt_in(
            caches("office-upload", "Cache de arquivos do Office", PRODUTIVIDADE, Base::Local, &["Microsoft/Office/16.0/OfficeFileCache"]),
            "Pode conter alterações ainda não sincronizadas de documentos abertos no Office. Confira o Centro de Upload antes.",
        ),
        opt_in(
            caches("lmstudio-legacy", "Modelos do LM Studio (pasta antiga)", IA, Base::Home, &[".cache/lm-studio/models"]),
            MODELS,
        ),
        opt_in(
            caches("iphone-backups", "Backups do iPhone/iPad", SISTEMA, Base::Roaming, &["Apple Computer/MobileSync/Backup"]),
            "São cópias do seu aparelho e podem ser a única. Só apague se tiver outro backup (iCloud, por exemplo).",
        ),
        opt_in(
            caches(
                "steam-partial",
                "Steam (downloads em andamento)",
                JOGOS,
                Base::SteamLibraries,
                &["steamapps/downloading", "steamapps/temp"],
            ),
            "Cancela atualizações e instalações pendentes; o Steam recomeça o download do zero.",
        ),
    ]
}

#[cfg(target_os = "macos")]
fn platform() -> Vec<JunkDef> {
    vec![
        opt_in(
            caches("android-images", "Imagens de sistema do Android SDK", DESENVOLVIMENTO, Base::Home, &["Library/Android/sdk/system-images"]),
            "Cada imagem tem GBs e precisa ser baixada de novo pelo SDK Manager para criar emuladores.",
        ),
        opt_in(
            caches("xcode-archives", "Xcode Archives", DESENVOLVIMENTO, Base::Home, &["Library/Developer/Xcode/Archives"]),
            "São os builds de release com símbolos (dSYMs). Sem eles, relatórios de falha de versões publicadas ficam ilegíveis.",
        ),
        opt_in(
            caches("simulators", "Simuladores do iOS (dispositivos)", DESENVOLVIMENTO, Base::Home, &["Library/Developer/CoreSimulator/Devices"]),
            "Apaga os simuladores com os apps e dados instalados neles; o Xcode recria os padrão.",
        ),
        opt_in(
            def(
                "docker-disk",
                "Disco do Docker Desktop",
                INFRA,
                Base::Home,
                vec![matching(
                    "Library/Containers/com.docker.docker/Data/vms",
                    &["Docker.raw", "Docker.qcow2"],
                    true,
                )],
            ),
            "APAGA todas as imagens, containers e VOLUMES (bancos de dados incluídos) do Docker. Feche o Docker antes; não há como recuperar os volumes. Para só devolver o espaço vazio sem apagar nada, use Compactar em Discos virtuais.",
        ),
        opt_in(
            caches("iphone-backups", "Backups do iPhone/iPad", SISTEMA, Base::Home, &["Library/Application Support/MobileSync/Backup"]),
            "São cópias do seu aparelho e podem ser a única. Só apague se tiver outro backup (iCloud, por exemplo).",
        ),
        opt_in(
            caches("lmstudio-legacy", "Modelos do LM Studio (pasta antiga)", IA, Base::Home, &[".cache/lm-studio/models"]),
            MODELS,
        ),
    ]
}

#[cfg(all(unix, not(target_os = "macos")))]
fn platform() -> Vec<JunkDef> {
    vec![
        opt_in(
            caches("android-images", "Imagens de sistema do Android SDK", DESENVOLVIMENTO, Base::Home, &["Android/Sdk/system-images"]),
            "Cada imagem tem GBs e precisa ser baixada de novo pelo SDK Manager para criar emuladores.",
        ),
        opt_in(
            caches("lmstudio-legacy", "Modelos do LM Studio (pasta antiga)", IA, Base::Home, &[".cache/lm-studio/models"]),
            MODELS,
        ),
        opt_in(
            caches("steam-partial", "Steam (downloads em andamento)", JOGOS, Base::Local, &["Steam/steamapps/downloading", "Steam/steamapps/temp"]),
            "Cancela atualizações e instalações pendentes; o Steam recomeça o download do zero.",
        ),
    ]
}
