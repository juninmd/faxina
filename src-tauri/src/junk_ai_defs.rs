//! Caches left behind by AI tooling: model runtimes, JIT kernels, agent CLIs and `npx`/MCP downloads.
//! Model stores the user pulled on purpose (Ollama, LM Studio) and chat transcripts are NOT listed.

#[allow(unused_imports)]
use crate::junk_defs::{caches, def, matching, opt_in, whole, Base, JunkDef, DAY};
#[allow(unused_imports)]
use crate::junk_groups::*;

pub fn definitions() -> Vec<JunkDef> {
    let mut v = vec![
        // Weights are opt-in on every OS; the Linux `xdgcache` rule excludes these folders.
        opt_in(
            caches(
                "ai-datasets",
                "Datasets e modelos baixados (Hugging Face, Whisper)",
                IA,
                Base::Home,
                &[
                    ".cache/huggingface/datasets",
                    ".cache/huggingface/assets",
                    ".cache/whisper",
                ],
            ),
            "Remove datasets, assets e modelos baixados. Eles precisam ser baixados novamente; isso pode consumir tempo e internet.",
        ),
        caches(
            "npx-cache",
            "npx e servidores MCP (pacotes baixados)",
            DESENVOLVIMENTO,
            Base::Home,
            &[".npm/_npx", ".npm/_logs"],
        ),
        opt_in(
            caches(
                "ai-weights",
                "Pesos de IA baixados (OCR, remoção de fundo, rostos, Keras)",
                IA,
                Base::Home,
                &[
                    ".u2net",
                    ".EasyOCR/model",
                    ".insightface/models",
                    ".paddleocr",
                    ".deepface/weights",
                    ".keras/datasets",
                    ".keras/models",
                ],
            ),
            "Modelos e conjuntos de dados que você baixou. Voltam a ser baixados na próxima vez que usar, o que pode levar horas.",
        ),
        caches(
            "gpu-jit",
            "Kernels de GPU compilados (Triton, CUDA, TorchInductor)",
            IA,
            Base::Home,
            &[".triton/cache", ".nv/ComputeCache"],
        ),
        caches(
            "ai-temp",
            "Compilações temporárias de IA (TorchInductor, TF Hub)",
            IA,
            Base::Temp,
            &["torchinductor_*", "tfhub_modules"],
        ),
        caches(
            "ai-agents",
            "Agentes de IA (Claude Code, Codex, Gemini, opencode, Ollama: snapshots e logs)",
            IA,
            Base::Home,
            &[
                ".claude/shell-snapshots",
                ".claude/statsig",
                ".codex/log",
                ".ollama/logs",
                ".gemini/tmp",
                ".local/share/opencode/log",
            ],
        ),
        caches(
            "conda-pkgs",
            "Conda/Mamba (pacotes baixados)",
            DESENVOLVIMENTO,
            Base::Home,
            &[
                ".conda/pkgs",
                "miniconda3/pkgs",
                "anaconda3/pkgs",
                "miniforge3/pkgs",
                "mambaforge/pkgs",
                "micromamba/pkgs",
            ],
        ),
    ];
    v.extend(platform());
    v
}

/// `~/.cache` is offered whole on Linux, so these only exist as separate entries elsewhere.
#[cfg(any(windows, target_os = "macos"))]
fn home_cache() -> Vec<JunkDef> {
    vec![
        def(
            "huggingface-xet-cache",
            "Hugging Face Xet (cache de transferência)",
            IA,
            Base::Home,
            vec![
                whole(".cache/huggingface/xet/logs"),
                whole(".cache/huggingface/xet/*/logs"),
                whole(".cache/huggingface/xet/*/chunk_cache"),
                whole(".cache/huggingface/xet/*/shard_cache"),
                whole(".cache/huggingface/xet/*/shard-cache"),
            ],
        ),
        caches(
            "uv-home",
            "uv (cache de pacotes Python)",
            DESENVOLVIMENTO,
            Base::Home,
            &[".cache/uv"],
        ),
        caches(
            "ai-tools-cache",
            "opencode e Unsloth (cache)",
            IA,
            Base::Home,
            &[".cache/opencode", ".cache/unsloth"],
        ),
        opt_in(
            caches(
                "llama-cache",
                "llama.cpp (modelos baixados)",
                IA,
                Base::Home,
                &[".cache/llama.cpp"],
            ),
            "Modelos GGUF baixados pelo llama.cpp com `-hf` ficam aqui, com vários GB cada. O próximo uso baixa de novo.",
        ),
    ]
}

#[cfg(windows)]
fn platform() -> Vec<JunkDef> {
    let mut v = home_cache();
    v.extend([
        def(
            "claude-changelog-cache",
            "Claude Code (notas de versão em cache)",
            IA,
            Base::Home,
            vec![matching(".claude/cache", &["changelog.md"], false)],
        ),
        caches(
            "npx-cache-local",
            "npx e servidores MCP (pacotes baixados)",
            DESENVOLVIMENTO,
            Base::Local,
            &["npm-cache/_npx", "npm-cache/_logs"],
        ),
        caches(
            "uv-local",
            "uv (cache de pacotes Python, Windows)",
            DESENVOLVIMENTO,
            Base::Local,
            &["uv/cache"],
        ),
        caches(
            "claude-cli",
            "Claude Code (cache da CLI)",
            IA,
            Base::Local,
            &["claude-cli-nodejs/Cache"],
        ),
        caches(
            "cuda-cache",
            "Cache de compilação CUDA (NVIDIA)",
            IA,
            Base::Roaming,
            &["NVIDIA/ComputeCache"],
        ),
        // Connection files of live kernels: only files untouched for a day can be dead sessions.
        JunkDef {
            min_age: DAY,
            ..caches(
                "jupyter-runtime",
                "Jupyter (arquivos de kernel em execução)",
                DESENVOLVIMENTO,
                Base::Roaming,
                &["jupyter/runtime"],
            )
        },
        caches(
            "chrome-devtools-mcp",
            "Chrome DevTools MCP (navegador baixado)",
            IA,
            Base::Home,
            &[".cache/chrome-devtools-mcp"],
        ),
        caches(
            "whichllm-cache",
            "whichllm (cache)",
            IA,
            Base::Home,
            &[".cache/whichllm"],
        ),
        caches(
            "vscode-ripgrep",
            "VS Code Ripgrep (binário baixado)",
            EDITORES,
            Base::Home,
            &[".cache/vscode-ripgrep"],
        ),
        opt_in(
            caches(
                "unsloth-studio",
                "Unsloth Studio (modelos, runtimes e ambiente)",
                IA,
                Base::Home,
                &[".unsloth"],
            ),
            "Apaga os modelos baixados, os runtimes compilados (llama.cpp, whisper.cpp) e o ambiente Python do Unsloth Studio; ele baixa e recompila de novo. Ajustes finos salvos dentro dessa pasta não têm outra cópia.",
        ),
        opt_in(
            caches(
                "litert-models",
                "LiteRT-LM (modelos baixados)",
                IA,
                Base::Home,
                &[".litert-lm/models"],
            ),
            "São os modelos de linguagem baixados pelo LiteRT-LM. Voltam a ser baixados quando você abrir o app de novo.",
        ),
        opt_in(
            caches(
                "coqui-tts-models",
                "Coqui TTS (modelos de voz)",
                IA,
                Base::Local,
                &["tts"],
            ),
            "Modelos de síntese de voz (XTTS e outros) baixados pelo Coqui TTS. O próximo uso baixa de novo; vozes clonadas a partir deles precisam ser recriadas.",
        ),
        opt_in(
            caches(
                "onnx-runtime-binaries",
                "ONNX Runtime (binários baixados)",
                IA,
                Base::Local,
                &["ort.pyke.io"],
            ),
            "Binários do ONNX Runtime baixados por ferramentas Rust. A próxima execução baixa de novo.",
        ),
        opt_in(
            caches(
                "ollama-installers",
                "Ollama (instaladores baixados)",
                INSTALADORES,
                Base::Local,
                &["Ollama/updates_v2"],
            ),
            "Instaladores antigos que o Ollama guardou para atualizar. A próxima atualização baixa de novo.",
        ),
        def(
            "ollama-logs",
            "Ollama (logs)",
            IA,
            Base::Local,
            vec![matching("Ollama", &["*.log"], false)],
        ),
    ]);
    v
}

#[cfg(target_os = "macos")]
fn platform() -> Vec<JunkDef> {
    let mut v = home_cache();
    v.push(caches(
        "uv-macos",
        "uv (cache de pacotes Python, macOS)",
        DESENVOLVIMENTO,
        Base::Cache,
        &["uv"],
    ));
    v.push(JunkDef {
        min_age: DAY,
        ..caches(
            "jupyter-runtime",
            "Jupyter (arquivos de kernel em execução)",
            DESENVOLVIMENTO,
            Base::Home,
            &["Library/Jupyter/runtime"],
        )
    });
    v
}

#[cfg(all(unix, not(target_os = "macos")))]
fn platform() -> Vec<JunkDef> {
    vec![JunkDef {
        min_age: DAY,
        ..caches(
            "jupyter-runtime",
            "Jupyter (arquivos de kernel em execução)",
            DESENVOLVIMENTO,
            Base::Local,
            &["jupyter/runtime"],
        )
    }]
}

#[cfg(test)]
mod tests {
    use super::definitions;
    use std::time::Duration;

    // Connection files of running kernels and servers must survive a clean: removing one orphans the notebook.
    #[test]
    fn jupyter_runtime_only_removes_connection_files_older_than_a_day() {
        let defs = definitions();
        let jupyter: Vec<_> = defs.iter().filter(|d| d.id == "jupyter-runtime").collect();
        assert!(
            !jupyter.is_empty(),
            "jupyter-runtime must exist on this platform"
        );
        for d in jupyter {
            assert!(
                d.min_age >= Duration::from_secs(24 * 60 * 60),
                "jupyter-runtime would delete connection files of live kernels"
            );
        }
    }
}
