//! On-disk layout of a checkout: which `.git` is real, where its admin dir lives, and the bounded
//! reads that establish both without trusting the checkout.

use std::ffi::OsStr;
use std::fs;
use std::io::Read;
#[cfg(windows)]
use std::path::{Component, Prefix};
use std::path::{Path, PathBuf};

use super::git::git;
use crate::scan::is_link;

/// A `.git` pointer file is a few dozen bytes; anything huge is not git's.
const GIT_FILE_LIMIT: u64 = 4096;

/// `<dir>/.git` when it is a real directory (a main checkout), never a link or pointer file.
pub(super) fn main_git_dir(dir: &Path) -> Option<PathBuf> {
    let git_dir = dir.join(".git");
    let meta = fs::symlink_metadata(&git_dir).ok()?;
    (meta.is_dir() && !is_link(&meta)).then_some(git_dir)
}

/// Admin directory of a linked worktree (`<repo>/.git/worktrees/<id>`, or the same layout under a
/// bare repo), or `None` for a main checkout, a submodule (`.../.git/modules/<id>`) or anything
/// whose back-reference disagrees.
pub(super) fn linked_worktree_admin(worktree: &Path) -> Option<PathBuf> {
    let git_file = worktree.join(".git");
    let text = read_small_file(&git_file)?;
    // Only the line terminator is git's; a trailing space belongs to the checkout path.
    let value = text
        .trim_end_matches(['\r', '\n'])
        .strip_prefix("gitdir:")?
        .trim_start_matches(' ');
    let raw = resolve_local(worktree, value)?;
    let meta = fs::symlink_metadata(&raw).ok()?;
    if !meta.is_dir() || is_link(&meta) {
        return None;
    }
    // Git ≥ 2.48 writes `..` with `worktree.useRelativePaths`; canonicalizing here, before the
    // shape check, keeps such checkouts working while a crafted `..` still lands outside
    // `worktrees/<id>` and is refused.
    let admin = fs::canonicalize(&raw).ok()?;
    if admin.parent()?.file_name()? != OsStr::new("worktrees") {
        return None;
    }
    // `git worktree add` writes the checkout path back into the admin dir. Requiring the two to
    // agree keeps a crafted `.git` file from naming metadata we would then remove.
    let back_raw = read_small_file(&admin.join("gitdir"))?;
    let back = resolve_local(&admin, back_raw.trim_end_matches(['\r', '\n']))?;
    same_path(&back, &git_file).then_some(admin)
}

/// Resolves a path written by git. Non-local (UNC/device) prefixes are refused; `..` is allowed
/// because git itself writes it, and every caller canonicalizes before acting on the result.
pub(super) fn resolve_local(base: &Path, raw: &str) -> Option<PathBuf> {
    if raw.is_empty() {
        return None;
    }
    let path = PathBuf::from(raw);
    let path = if path.is_absolute() {
        path
    } else {
        base.join(path)
    };
    if !path.is_absolute() {
        return None;
    }
    #[cfg(windows)]
    match path.components().next() {
        Some(Component::Prefix(prefix))
            if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) => {}
        _ => return None,
    }
    Some(path)
}

fn read_small_file(path: &Path) -> Option<String> {
    let meta = fs::symlink_metadata(path).ok()?;
    if !meta.is_file() || is_link(&meta) {
        return None;
    }
    // Read from the handle, bounded: a path swapped after the check cannot turn this into an
    // unbounded read.
    let file = fs::File::open(path).ok()?;
    let handle = file.metadata().ok()?;
    if !handle.is_file() || handle.len() > GIT_FILE_LIMIT {
        return None;
    }
    let mut buf = Vec::new();
    (&file)
        .take(GIT_FILE_LIMIT + 1)
        .read_to_end(&mut buf)
        .ok()?;
    if buf.len() as u64 > GIT_FILE_LIMIT {
        return None;
    }
    String::from_utf8(buf).ok()
}

pub(crate) fn same_path(a: &Path, b: &Path) -> bool {
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

/// The repository's common dir, as git itself reports it.
pub(super) fn common_dir(worktree: &Path) -> Option<PathBuf> {
    let raw = git(worktree, &["rev-parse", "--git-common-dir"]).ok()?;
    let path = resolve_local(worktree, raw.trim_end_matches(['\r', '\n']))?;
    fs::canonicalize(path).ok()
}

/// True only for a real `<common>/worktrees/<id>`: the admin dir must sit directly below the
/// repository's own common dir, so no crafted path can make us move anything else.
pub(super) fn admin_under_common(admin: &Path, common: &Path) -> bool {
    let (Ok(admin), Ok(common)) = (fs::canonicalize(admin), fs::canonicalize(common)) else {
        return false;
    };
    admin.parent().and_then(Path::parent) == Some(common.as_path())
        && admin.parent().and_then(Path::file_name) == Some(OsStr::new("worktrees"))
}
