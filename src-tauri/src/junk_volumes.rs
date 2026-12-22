//! The shallow walk over volume roots that the store discoveries share (`junk_models`,
//! `junk_builds`). Never follows links and never enters personal or system trees.

use std::fs;
use std::path::{Path, PathBuf};

use rayon::prelude::*;

use crate::scan::is_link;

/// How deep below a volume root a store may live (`E:\models`, `D:\ai\models`, `D:\Tools\ai\models`).
const MAX_DEPTH: usize = 3;

/// Names never descended into: OS data, installed software and personal libraries.
const SKIP_VOLUME_NAMES: &[&str] = &[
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

/// Folders that `claim` recognises by path and lowercase name, sorted and listed once. A claimed
/// folder owns everything below it: listing its children again would double count.
pub fn discover<T: Send>(
    volumes: &[PathBuf],
    claim: impl Fn(&Path, &str) -> Option<T> + Sync,
) -> Vec<(PathBuf, T)> {
    let mut found: Vec<(PathBuf, T)> = volumes
        .par_iter()
        .flat_map(|volume| {
            let mut out = Vec::new();
            walk(volume, 0, &claim, &mut out);
            out
        })
        .collect();
    found.sort_by(|a, b| a.0.cmp(&b.0));
    found.dedup_by(|a, b| a.0 == b.0);
    found
}

fn walk<T>(
    dir: &Path,
    depth: usize,
    claim: &impl Fn(&Path, &str) -> Option<T>,
    out: &mut Vec<(PathBuf, T)>,
) {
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
        match claim(&path, &name) {
            Some(kind) => out.push((path, kind)),
            None => subdirs.push(path),
        }
    }
    for subdir in subdirs {
        walk(&subdir, depth + 1, claim, out);
    }
}
