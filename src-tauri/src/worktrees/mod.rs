//! Linked Git worktrees, with a verdict that comes from git itself and never from a folder name:
//! clean tree, no commit outside a remote-tracking ref and no lock. Discovery only follows a
//! `.git` *file* that points into `<repo>/.git/worktrees/<id>` (submodules use `modules/`, main
//! checkouts use a `.git` directory).
//!
//! Not every reason to hold a checkout back is the same, so the screen offers two explicit
//! opt-ins instead of a single yes/no. Local work — uncommitted files, commits outside the remote,
//! a stash — is *recoverable*: the checkout goes to the trash and the commits stay in the shared
//! repository. A detached HEAD with commits outside the remote, initialized submodules or a
//! repository whose linked worktrees would lose their metadata need the *definitive* opt-in,
//! because that work exists nowhere else. A lock, a repository-declared filter and metadata that
//! does not belong to the expected repository are refused for good: no opt-in passes them.
//!
//! Git runs with a cleared environment and `core.fsmonitor` off, and a repository that declares a
//! local clean/process filter is refused instead of inspected: running `git status` there would
//! execute commands the repository chose (CWE-94). The admin directory is re-validated against
//! the repository's own common dir before it leaves the disk, and it travels through the same
//! trash as the checkout (never `remove_dir_all`), so a swapped path cannot take anything else.

use serde::{Deserialize, Serialize};

mod find;
mod git;
mod layout;
mod remove;
mod state;
#[cfg(test)]
mod tests;

pub use find::find;
pub(crate) use layout::same_path;
pub use remove::remove;

/// What a checkout needs before it may leave the disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Allowance {
    /// Git confirms every commit is on a remote-tracking ref: removable right away.
    Synced,
    /// Removable with an explicit opt-in: the files land in the trash and the commits stay in the
    /// shared repository.
    Recoverable,
    /// Removable only with the "definitive loss" opt-in: something exists nowhere else.
    Definitive,
    /// No opt-in takes it: git or the layout refuses the removal.
    Never,
}

/// How much the user allowed when asking for a removal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OptIn {
    /// Only what git confirms.
    Synced,
    /// Also local work that stays recoverable.
    Local,
    /// Also work that exists nowhere else.
    Definitive,
}

impl Allowance {
    /// The least opt-in that permits this checkout; `None` when none does.
    fn requires(self) -> Option<OptIn> {
        match self {
            Self::Synced => Some(OptIn::Synced),
            Self::Recoverable => Some(OptIn::Local),
            Self::Definitive => Some(OptIn::Definitive),
            Self::Never => None,
        }
    }
}

/// Refuses the removal unless the user allowed this much; `reason` is the text shown on screen.
fn permitted(allowance: Allowance, opt_in: OptIn, reason: Option<&str>) -> Result<(), String> {
    match allowance.requires() {
        Some(needed) if opt_in >= needed => Ok(()),
        _ => Err(reason
            .unwrap_or("esta worktree não pode ser removida")
            .to_string()),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Worktree {
    pub path: String,
    /// `"worktree"` (linked checkout) or `"repository"` (a main checkout with its own `.git`).
    pub kind: &'static str,
    pub branch: String,
    pub head: String,
    /// Last commit, seconds since the epoch.
    pub modified: u64,
    pub size: u64,
    pub files: u64,
    /// Ignored entries that would leave with the checkout (build output, dependencies, `.env`).
    /// They are not part of the remote history, but they are what the trash is for.
    pub ignored: u64,
    /// How far an explicit opt-in can go; `reason` says why when it is not `synced`.
    pub allowance: Allowance,
    /// Why the removal is held back; `None` when the checkout is synced.
    pub reason: Option<String>,
    /// Commits outside every remote-tracking ref.
    pub ahead: u64,
    /// Entries with uncommitted changes (tracked or untracked).
    pub changes: u64,
}

/// Search progress: `walk` counts folders visited, `check` counts worktrees verified by git.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tick {
    pub phase: &'static str,
    pub done: u64,
    pub total: u64,
    pub found: u64,
    pub current: String,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Removed {
    pub freed: u64,
    pub removed: Vec<String>,
    pub failed: Vec<Failure>,
    /// Cleanup that did not stop the removal, e.g. git metadata left behind for `worktree prune`.
    pub warnings: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Failure {
    pub path: String,
    pub error: String,
}

/// What `remove` did with one worktree.
#[derive(Debug)]
pub struct Outcome {
    pub freed: u64,
    pub warnings: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Kind {
    Worktree,
    Repository,
}
