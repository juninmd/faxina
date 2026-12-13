//! What git confirms about a checkout, and the hardest reason that holds it back.

use std::fs;
use std::path::Path;

use super::git::git;
use super::layout::{admin_under_common, common_dir, same_path};
use super::Allowance;

#[derive(Default)]
pub(super) struct State {
    pub(super) branch: String,
    pub(super) head: String,
    pub(super) modified: u64,
    pub(super) ignored: u64,
    /// Commits outside every remote-tracking ref.
    pub(super) ahead: u64,
    /// Entries git reports as changed (tracked or untracked); ignored ones are counted apart.
    pub(super) changes: u64,
    /// The checkout sits on a detached HEAD, so only its admin dir names those commits.
    pub(super) detached: bool,
    /// Why the checkout may not be removed; `None` when every check passed.
    pub(super) block: Option<Block>,
}

/// One reason a checkout stays on the disk, with how far an explicit opt-in may go against it.
pub(super) enum Block {
    /// Nothing on this screen overrides it: git or the layout refuses the removal.
    Never(String),
    /// The checkout goes to the trash and the commits stay in the shared repository.
    Recoverable(String),
    /// Something exists nowhere else (a detached HEAD's commits, the submodule history kept in the
    /// admin dir): only the "definitive loss" opt-in may take it.
    Definitive(String),
}

impl Block {
    pub(super) fn text(&self) -> &str {
        match self {
            Self::Never(text) | Self::Recoverable(text) | Self::Definitive(text) => text,
        }
    }

    pub(super) fn allowance(&self) -> Allowance {
        match self {
            Self::Never(_) => Allowance::Never,
            Self::Recoverable(_) => Allowance::Recoverable,
            Self::Definitive(_) => Allowance::Definitive,
        }
    }

    /// A harder reason always wins the one line shown on screen.
    fn severity(&self) -> u8 {
        match self {
            Self::Recoverable(_) => 1,
            Self::Definitive(_) => 2,
            Self::Never(_) => 3,
        }
    }
}

impl State {
    /// Keeps the hardest reason; an equal one loses, so the checks below decide the rest of the
    /// order — the most immediate thing to fix comes first.
    pub(super) fn hold(&mut self, block: Block) {
        let harder = self
            .block
            .as_ref()
            .is_none_or(|current| block.severity() > current.severity());
        if harder {
            self.block = Some(block);
        }
    }

    pub(super) fn allowance(&self) -> Allowance {
        self.block
            .as_ref()
            .map_or(Allowance::Synced, Block::allowance)
    }
}

/// A checkout whose state could not be established at all: no opt-in may guess it.
pub(super) fn refused(reason: String) -> State {
    State {
        block: Some(Block::Never(reason)),
        ..State::default()
    }
}

/// Everything git has to confirm before a checkout may leave the disk. The reasons are shown in
/// the UI, so they say what to do next; branch, head and the counters are filled even when a check
/// holds the removal back, so a kept worktree is still identified on screen.
pub(super) fn read_state(path: &Path, admin: Option<&Path>) -> State {
    let top = match git(path, &["rev-parse", "--show-toplevel"]) {
        Ok(top) => top,
        Err(reason) => return refused(reason),
    };
    let mut state = State::default();
    if !same_path(Path::new(top.trim_end_matches(['\r', '\n'])), path) {
        return refused("o .git aponta para outro checkout".into());
    }
    let Some(common) = common_dir(path) else {
        return refused("não foi possível localizar o repositório desta worktree".into());
    };
    let consistent = match admin {
        Some(admin) => admin_under_common(admin, &common),
        None => same_path(&common, &path.join(".git")),
    };
    if !consistent {
        return refused("os metadados deste checkout não estão no repositório esperado".into());
    }
    // A filter declared by the repository would run as a command during `git status`; refuse
    // before any command that converts file contents.
    match git(path, &["config", "--list", "--show-scope"]) {
        Ok(list) if declares_filter(&list) => {
            return refused(
                "o repositório define filtros Git (filter.*): confira à mão antes".into(),
            );
        }
        Ok(_) => {}
        Err(reason) => return refused(reason),
    }
    let status = match git(
        path,
        &[
            "status",
            "--porcelain=v2",
            "--branch",
            "--untracked-files=normal",
            "--ignored=traditional",
        ],
    ) {
        Ok(status) => status,
        Err(reason) => return refused(reason),
    };
    for line in status.lines() {
        if let Some(value) = line.strip_prefix("# branch.head ") {
            state.detached = value == "(detached)";
            state.branch = if state.detached {
                "HEAD destacado".to_string()
            } else {
                value.to_string()
            };
        } else if let Some(value) = line.strip_prefix("# branch.oid ") {
            if value != "(initial)" {
                state.head = value.chars().take(8).collect();
            }
        } else if line.starts_with('!') {
            // Porcelain v2 marks ignored entries with `! <path>` (`!!` is v1).
            state.ignored += 1;
        } else if !line.starts_with('#') && !line.trim().is_empty() {
            state.changes += 1;
        }
    }
    if let Ok(last) = git(path, &["log", "-1", "--format=%ct"]) {
        state.modified = last.trim().parse().unwrap_or(0);
    }
    // Uncommitted files come first: they only exist in this checkout until someone commits them,
    // and the trash is where they end up.
    if state.changes > 0 {
        state.hold(Block::Recoverable(if state.changes == 1 {
            "tem 1 alteração local (não commitada)".to_string()
        } else {
            format!("tem {} alterações locais (não commitadas)", state.changes)
        }));
    }
    // For a linked worktree, submodule git dirs live below its admin dir; moving that dir takes
    // commits that only exist there. A main checkout carries its own `.git`, so a restore of the
    // trash brings the whole thing back.
    let modules = admin.unwrap_or(&common).join("modules");
    if modules.is_dir() {
        state.hold(if admin.is_some() {
            Block::Definitive(
                "tem submódulos inicializados: o histórico deles existe só nos metadados desta worktree"
                    .to_string(),
            )
        } else {
            Block::Recoverable(
                "tem submódulos inicializados: o histórico deles vai junto para a Lixeira".to_string(),
            )
        });
    }
    if admin.is_none() {
        let linked = fs::read_dir(common.join("worktrees")).is_ok_and(|mut d| d.next().is_some());
        if linked {
            state.hold(Block::Definitive(
                "tem worktrees vinculadas: elas perdem os metadados (`git worktree list`)".into(),
            ));
        }
        // `rev-parse --verify` fails both for "no stash" and for a git that timed out, so an
        // unanswered probe would read as "nothing stashed"; for-each-ref answers empty instead.
        match git(
            path,
            &[
                "for-each-ref",
                "--count=1",
                "--format=%(refname)",
                "refs/stash",
            ],
        ) {
            Ok(stash) if stash.trim().is_empty() => {}
            Ok(_) => state.hold(Block::Recoverable(
                "tem alterações guardadas no stash (saem junto com o .git, para a Lixeira)".into(),
            )),
            Err(reason) => state.hold(Block::Never(reason)),
        }
    }
    match git(
        path,
        &[
            "for-each-ref",
            "--count=1",
            "--format=%(refname)",
            "refs/remotes",
        ],
    ) {
        Ok(remotes) if remotes.trim().is_empty() => state.hold(Block::Recoverable(
            "sem referência remota: nenhum fetch foi feito".into(),
        )),
        Ok(_) => {}
        Err(reason) => state.hold(Block::Never(reason)),
    }
    if state.head.is_empty() {
        state.hold(Block::Recoverable(
            "o repositório ainda não tem commits".into(),
        ));
        return state;
    }
    // A main checkout owns every branch and tag, so all of them must be on the remote; a linked
    // worktree only answers for its own HEAD (the branches stay in the main repository).
    // The stash is held back on its own; its stash and index commits are not local work.
    let mut args = vec!["rev-list", "--count"];
    if admin.is_none() {
        args.extend(["--exclude=refs/stash", "--all"]);
    } else {
        args.push("HEAD");
    }
    args.extend(["--not", "--remotes"]);
    match git(path, &args) {
        Ok(ahead) => match ahead.trim().parse::<u64>() {
            Ok(count) => {
                state.ahead = count;
                if count > 0 {
                    // Without a branch, the admin dir is the only thing naming these commits: once
                    // it leaves, nothing local reaches them again until git collects them.
                    state.hold(if state.detached {
                        Block::Definitive(format!(
                            "HEAD destacado: {count} commit(s) fora do remoto sem branch apontando para eles"
                        ))
                    } else if count == 1 {
                        Block::Recoverable("1 commit local fora do remoto".into())
                    } else {
                        Block::Recoverable(format!("{count} commits locais fora do remoto"))
                    });
                }
            }
            Err(_) => state.hold(Block::Never("git devolveu uma contagem inesperada".into())),
        },
        Err(reason) => state.hold(Block::Never(reason)),
    }
    state
}

/// True when the repository itself (local or worktree scope) defines a filter command. Global
/// config is not considered: it belongs to the machine, not to the scanned checkout.
pub(super) fn declares_filter(config: &str) -> bool {
    config.lines().any(|line| {
        let Some((scope, rest)) = line.split_once('\t') else {
            return false;
        };
        if !matches!(scope, "local" | "worktree") {
            return false;
        }
        // The subsection name may itself contain `=` or `.`, so match the whole entry: a
        // false positive only refuses a checkout, a miss would run the command.
        let entry = rest.to_ascii_lowercase();
        entry.starts_with("filter.")
            && [".clean", ".smudge", ".process"]
                .iter()
                .any(|suffix| entry.contains(suffix))
    })
}
