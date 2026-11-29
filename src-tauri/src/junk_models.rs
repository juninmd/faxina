//! Model stores on every volume: folders whose name and layout say "weights downloaded or
//! rebuilt on demand" (Ollama, Hugging Face, GGUF/safetensors drops).
//!
//! Only volume roots are walked, never links, and personal/system trees are skipped by name.
//! The caller offers the result as an opt-in cleanup: a store may also hold weights trained
//! locally, which downloading cannot bring back.

use std::fs;
use std::path::{Path, PathBuf};

use rayon::prelude::*;

use crate::scan::is_link;

/// How deep below a volume root a store may live (`E:\models`, `D:\ai\models`, `D:\Tools\ai\models`).
const MAX_DEPTH: usize = 3;
/// How deep inside a candidate folder we look for a weight file.
const WEIGHT_DEPTH: usize = 2;
/// Small files are configs, vocabularies and thumbnails, not weights.
const MIN_WEIGHT_BYTES: u64 = 16 * 1024 * 1024;

/// Folder names that usually mean "downloaded models". Matched case-insensitively.
const STORE_NAMES: &[&str] = &[
    "models",
    "modelos",
    "weights",
    "checkpoints",
    "ckpt",
    "hub",
    "huggingface",
    "llm",
    "loras",
    "diffusion",
];

/// Names never descended into: OS data, installed software and personal libraries.
pub(crate) const SKIP_VOLUME_NAMES: &[&str] = &[
    "users",
    "windows",
    "program files",
    "program files (x86)",
    "programdata",
    "$recycle.bin",
    "system volume information",
    "node_modules",
    ".git",
    "appdata",
    "onedrive",
    "documents",
    "desktop",
    "pictures",
    "videos",
    "music",
    "downloads",
    "download",
];

/// Formats that only exist because something was downloaded or trained.
const WEIGHT_EXTENSIONS: &[&str] = &[
    "gguf",
    "safetensors",
    "litertlm",
    "onnx",
    "pth",
    "pt",
    "ckpt",
];

pub fn discover(volumes: &[PathBuf]) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = volumes
        .par_iter()
        .flat_map(|volume| {
            let mut out = Vec::new();
            walk(volume, 0, &mut out);
            out
        })
        .collect();
    found.sort();
    found.dedup();
    found
}

fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth >= MAX_DEPTH {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut subdirs = Vec::new();
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        // Junctions and symlinks can point anywhere; the disk map never follows them either.
        if is_link(&meta) || !meta.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_lowercase();
        if SKIP_VOLUME_NAMES.contains(&name.as_str()) {
            continue;
        }
        let path = entry.path();
        if STORE_NAMES.contains(&name.as_str()) && looks_like_store(&path) {
            out.push(path);
            // A store owns everything below it; listing its children again would double count.
            continue;
        }
        subdirs.push(path);
    }
    for subdir in subdirs {
        walk(&subdir, depth + 1, out);
    }
}

/// Ollama (`blobs` + `manifests`), Hugging Face (`hub/models--*`) or plain weight files.
fn looks_like_store(dir: &Path) -> bool {
    let mut blobs = false;
    let mut manifests = false;
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if is_link(&meta) {
            continue;
        }
        if meta.is_file() {
            if is_weight(&entry.path(), &meta) {
                return true;
            }
            continue;
        }
        match entry.file_name().to_string_lossy().to_lowercase().as_str() {
            "blobs" => blobs = true,
            "manifests" => manifests = true,
            _ => {}
        }
    }
    (blobs && manifests) || has_huggingface_hub(dir) || contains_weights(dir, WEIGHT_DEPTH)
}

/// `hub/models--org--name/{snapshots,blobs}` is Hugging Face's cache layout.
fn has_huggingface_hub(dir: &Path) -> bool {
    let hub = dir.join("hub");
    let Ok(entries) = fs::read_dir(&hub) else {
        return false;
    };
    entries.flatten().any(|entry| {
        let name = entry.file_name().to_string_lossy().to_lowercase();
        name.starts_with("models--") || name.starts_with("datasets--")
    })
}

fn contains_weights(dir: &Path, depth: usize) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if is_link(&meta) {
            continue;
        }
        if meta.is_file() && is_weight(&entry.path(), &meta) {
            return true;
        }
        if depth > 0 && meta.is_dir() && contains_weights(&entry.path(), depth - 1) {
            return true;
        }
    }
    false
}

fn is_weight(path: &Path, meta: &fs::Metadata) -> bool {
    meta.len() >= MIN_WEIGHT_BYTES
        && path
            .extension()
            .and_then(|ext| ext.to_str())
            .map(str::to_lowercase)
            .is_some_and(|ext| WEIGHT_EXTENSIONS.contains(&ext.as_str()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dirs(path: &Path) {
        fs::create_dir_all(path).unwrap();
    }

    fn weight(path: &Path) {
        if let Some(parent) = path.parent() {
            dirs(parent);
        }
        let file = fs::File::create(path).unwrap();
        file.set_len(MIN_WEIGHT_BYTES).unwrap();
    }

    #[test]
    fn finds_an_ollama_store_at_the_volume_root() {
        let volume = tempfile::tempdir().unwrap();
        dirs(&volume.path().join("models/blobs"));
        dirs(&volume.path().join("models/manifests/registry.ollama.ai"));
        assert_eq!(
            discover(&[volume.path().to_path_buf()]),
            vec![volume.path().join("models")]
        );
    }

    #[test]
    fn finds_a_plain_weights_folder_and_ignores_small_configs() {
        let volume = tempfile::tempdir().unwrap();
        weight(&volume.path().join("ai/models/llm/model.gguf"));
        dirs(&volume.path().join("work/checkpoints"));
        fs::write(volume.path().join("work/checkpoints/config.json"), "{}").unwrap();
        let found = discover(&[volume.path().to_path_buf()]);
        assert_eq!(found, vec![volume.path().join("ai/models")]);
    }

    #[test]
    fn recognises_a_huggingface_hub() {
        let volume = tempfile::tempdir().unwrap();
        dirs(
            &volume
                .path()
                .join("huggingface/hub/models--org--name/snapshots"),
        );
        let found = discover(&[volume.path().to_path_buf()]);
        assert_eq!(found, vec![volume.path().join("huggingface")]);
    }

    #[test]
    fn skips_personal_and_system_trees() {
        let volume = tempfile::tempdir().unwrap();
        weight(&volume.path().join("Users/ana/Downloads/models/model.gguf"));
        weight(&volume.path().join("Documents/models/model.safetensors"));
        weight(&volume.path().join("ProgramData/models/model.onnx"));
        assert!(discover(&[volume.path().to_path_buf()]).is_empty());
    }

    #[test]
    fn lists_a_nested_store_once() {
        let volume = tempfile::tempdir().unwrap();
        dirs(&volume.path().join("models/blobs"));
        dirs(&volume.path().join("models/manifests"));
        weight(&volume.path().join("models/llm/model.gguf"));
        assert_eq!(
            discover(&[volume.path().to_path_buf()]),
            vec![volume.path().join("models")]
        );
    }

    /// Manual smoke on the real machine: lists the stores the scanner would offer.
    #[test]
    #[ignore = "reads every mounted volume; run explicitly with --ignored --nocapture"]
    fn stores_on_this_machine() {
        let volumes: Vec<PathBuf> = crate::disks::list_disks()
            .into_iter()
            .map(|disk| PathBuf::from(disk.mount))
            .collect();
        let started = std::time::Instant::now();
        let found = discover(&volumes);
        println!("{} store(s) in {:?}", found.len(), started.elapsed());
        for path in found {
            let (bytes, files) = crate::junk::dir_size(&path);
            println!(
                "  {} — {:.1} GB, {files} files",
                path.display(),
                bytes as f64 / 1_073_741_824.0
            );
        }
    }
}
