use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use super::find::MAX_ITEMS;
use super::layout::linked_worktree_admin;
#[cfg(windows)]
use super::layout::resolve_local;
use super::state::declares_filter;
use super::*;

fn available() -> bool {
    Command::new("git")
        .arg("--version")
        .output()
        .is_ok_and(|o| o.status.success())
}

/// Runs git with an identity of its own: CI runners have no global user configured.
fn git_ok(dir: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args([
            "-c",
            "user.name=Faxina Test",
            "-c",
            "user.email=faxina@example.com",
            "-c",
            "commit.gpgsign=false",
            "-c",
            "init.defaultBranch=main",
        ])
        .args(args)
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).into_owned()
}

fn repo_with_remote(root: &Path) -> PathBuf {
    let origin = root.join("origin.git");
    git_ok(root, &["init", "--bare", origin.to_str().unwrap()]);
    let repo = root.join("repo");
    git_ok(root, &["init", repo.to_str().unwrap()]);
    fs::write(repo.join("README.md"), "main\n").unwrap();
    git_ok(&repo, &["add", "."]);
    git_ok(&repo, &["commit", "-m", "initial"]);
    git_ok(
        &repo,
        &["remote", "add", "origin", origin.to_str().unwrap()],
    );
    git_ok(&repo, &["push", "-u", "origin", "main"]);
    repo
}

fn worktree(repo: &Path, path: &Path, branch: &str) {
    git_ok(
        repo,
        &["worktree", "add", "-b", branch, path.to_str().unwrap()],
    );
}

fn by_name<'a>(found: &'a [Worktree], name: &str) -> &'a Worktree {
    found
        .iter()
        .find(|w| Path::new(&w.path).file_name() == Some(OsStr::new(name)))
        .unwrap_or_else(|| panic!("{name} not found in {found:?}"))
}

#[test]
fn each_reason_to_hold_a_checkout_back_gets_its_own_opt_in() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let repo = repo_with_remote(volume.path());

    let synced = volume.path().join("synced");
    worktree(&repo, &synced, "feature/synced");
    fs::write(synced.join("work.txt"), "done\n").unwrap();
    fs::write(synced.join(".gitignore"), ".env\n").unwrap();
    git_ok(&synced, &["add", "."]);
    git_ok(&synced, &["commit", "-m", "work"]);
    git_ok(&synced, &["push", "-u", "origin", "feature/synced"]);
    // Ignored content is not tracked work: it leaves with the checkout, in the trash.
    fs::write(synced.join(".env"), "SECRET=1\n").unwrap();

    let pending = volume.path().join("pending");
    worktree(&repo, &pending, "feature/pending");
    fs::write(pending.join("work.txt"), "later\n").unwrap();
    git_ok(&pending, &["add", "."]);
    git_ok(&pending, &["commit", "-m", "not pushed"]);

    let dirty = volume.path().join("dirty");
    worktree(&repo, &dirty, "feature/dirty");
    fs::write(dirty.join("scratch.txt"), "unsaved\n").unwrap();

    let stashed = volume.path().join("stashed");
    worktree(&repo, &stashed, "feature/stashed");
    fs::write(stashed.join("README.md"), "changed\n").unwrap();
    git_ok(&stashed, &["stash", "push", "-m", "wip"]);

    // The commit is made *while* detached, so only the admin dir names it.
    let detached = volume.path().join("detached");
    worktree(&repo, &detached, "feature/detached");
    git_ok(&detached, &["checkout", "--detach"]);
    fs::write(detached.join("loose.txt"), "nowhere else\n").unwrap();
    git_ok(&detached, &["add", "."]);
    git_ok(&detached, &["commit", "-m", "detached work"]);

    // A repo with no remote at all must not look synced just because `--not --remotes` is 0.
    let local = volume.path().join("local");
    git_ok(volume.path(), &["init", local.to_str().unwrap()]);
    fs::write(local.join("a.txt"), "local\n").unwrap();
    git_ok(&local, &["add", "."]);
    git_ok(&local, &["commit", "-m", "local"]);
    let lonely = volume.path().join("lonely");
    worktree(&local, &lonely, "feature/lonely");

    let found = find(volume.path(), &|_| {});
    let ok = by_name(&found, "synced");
    assert_eq!(ok.allowance, Allowance::Synced, "{:?}", ok.reason);
    assert!(ok.reason.is_none());
    assert_eq!(ok.branch, "feature/synced");
    assert!(!ok.head.is_empty() && ok.modified > 0);
    assert!(ok.size > 0 && ok.files > 0);
    assert_eq!(ok.ignored, 1, "the ignored .env is reported");
    assert_eq!((ok.ahead, ok.changes), (0, 0));

    // Stashes live in the common git dir and survive the removal: they do not hold it back.
    assert_eq!(by_name(&found, "stashed").allowance, Allowance::Synced);

    let blocked = by_name(&found, "lonely");
    assert_eq!(blocked.allowance, Allowance::Recoverable);
    assert!(blocked
        .reason
        .as_deref()
        .unwrap()
        .contains("sem referência remota"));

    let blocked = by_name(&found, "pending");
    assert_eq!(blocked.allowance, Allowance::Recoverable);
    assert_eq!(blocked.ahead, 1);
    assert!(blocked
        .reason
        .as_deref()
        .unwrap()
        .contains("fora do remoto"));
    // A held-back checkout is still identified on screen.
    assert_eq!(blocked.branch, "feature/pending");
    assert!(!blocked.head.is_empty());

    let blocked = by_name(&found, "dirty");
    assert_eq!(blocked.allowance, Allowance::Recoverable);
    assert_eq!(blocked.changes, 1);
    assert!(blocked
        .reason
        .as_deref()
        .unwrap()
        .contains("alteração local"));

    let blocked = by_name(&found, "detached");
    assert_eq!(blocked.allowance, Allowance::Definitive);
    assert_eq!(blocked.ahead, 1);
    assert!(blocked.reason.as_deref().unwrap().contains("destacado"));

    // The main checkout is listed as a repository, and its linked worktrees hold it back.
    let main = by_name(&found, "repo");
    assert_eq!(main.kind, "repository");
    assert_eq!(main.allowance, Allowance::Definitive);
    assert!(main
        .reason
        .as_deref()
        .unwrap()
        .contains("worktrees vinculadas"));
    // Searching from inside a worktree never offers that same folder for deletion.
    assert!(find(&synced, &|_| {}).is_empty());
}

#[test]
fn a_local_opt_in_takes_unpushed_work_and_keeps_the_branch_in_the_repository() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let repo = repo_with_remote(volume.path());
    let pending = volume.path().join("pending");
    worktree(&repo, &pending, "feature/pending");
    fs::write(pending.join("work.txt"), "later\n").unwrap();
    git_ok(&pending, &["add", "."]);
    git_ok(&pending, &["commit", "-m", "not pushed"]);
    let admin = linked_worktree_admin(&pending).unwrap();

    let refused = remove(&pending, OptIn::Synced).unwrap_err();
    assert!(refused.contains("fora do remoto"), "{refused}");
    assert!(
        pending.exists() && admin.exists(),
        "a refusal removes nothing"
    );

    let outcome = remove(&pending, OptIn::Local).unwrap();
    assert!(outcome.freed > 0);
    assert!(outcome.warnings.is_empty(), "{:?}", outcome.warnings);
    assert!(!pending.exists() && !admin.exists());
    // The branch and its commit stay in the shared repository: only the checkout left.
    let kept = git_ok(&repo, &["log", "-1", "--format=%s", "feature/pending"]);
    assert_eq!(kept.trim(), "not pushed");
}

#[test]
fn uncommitted_files_leave_only_with_the_opt_in() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let repo = repo_with_remote(volume.path());
    let checkout = volume.path().join("dirty");
    worktree(&repo, &checkout, "feature/dirty");
    fs::write(checkout.join("scratch.txt"), "unsaved\n").unwrap();

    let refused = remove(&checkout, OptIn::Synced).unwrap_err();
    assert!(refused.contains("alteração local"), "{refused}");
    assert!(checkout.exists(), "a refusal removes nothing");

    assert!(remove(&checkout, OptIn::Local).unwrap().freed > 0);
    assert!(!checkout.exists());
}

#[test]
fn work_that_exists_nowhere_else_needs_the_definitive_opt_in() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let repo = repo_with_remote(volume.path());
    let checkout = volume.path().join("detached");
    worktree(&repo, &checkout, "feature/detached");
    git_ok(&checkout, &["checkout", "--detach"]);
    fs::write(checkout.join("loose.txt"), "nowhere else\n").unwrap();
    git_ok(&checkout, &["add", "."]);
    git_ok(&checkout, &["commit", "-m", "detached work"]);

    assert_eq!(
        by_name(&find(volume.path(), &|_| {}), "detached").allowance,
        Allowance::Definitive
    );
    let refused = remove(&checkout, OptIn::Local).unwrap_err();
    assert!(refused.contains("destacado"), "{refused}");
    assert!(checkout.exists(), "a refusal removes nothing");

    assert!(remove(&checkout, OptIn::Definitive).unwrap().freed > 0);
    assert!(!checkout.exists());
}

#[test]
fn removal_refuses_changes_made_after_the_search_then_cleans_the_git_metadata() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let repo = repo_with_remote(volume.path());
    let checkout = volume.path().join("checkout");
    worktree(&repo, &checkout, "feature/remove");
    fs::write(checkout.join("work.txt"), "done\n").unwrap();
    git_ok(&checkout, &["add", "."]);
    git_ok(&checkout, &["commit", "-m", "work"]);
    git_ok(&checkout, &["push", "-u", "origin", "feature/remove"]);

    let admin = linked_worktree_admin(&checkout).unwrap();
    assert!(admin.is_dir());

    // A new local file after the scan is exactly what the second check must catch: the opt-in
    // travels with the request, it never becomes a blanket permission.
    fs::write(checkout.join("late.txt"), "not committed\n").unwrap();
    let refused = remove(&checkout, OptIn::Synced).unwrap_err();
    assert!(refused.contains("alteração local"), "{refused}");
    assert!(checkout.exists(), "nothing may be removed on a refusal");

    fs::remove_file(checkout.join("late.txt")).unwrap();
    let outcome = remove(&checkout, OptIn::Synced).unwrap();
    assert!(outcome.freed > 0);
    assert!(outcome.warnings.is_empty(), "{:?}", outcome.warnings);
    assert!(!checkout.exists());
    assert!(
        !admin.exists(),
        "the worktree entry must not stay as a ghost"
    );
    let list = git_ok(&repo, &["worktree", "list", "--porcelain"]);
    assert!(!list.contains("checkout"), "{list}");
}

#[test]
fn a_locked_worktree_is_never_removed() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let repo = repo_with_remote(volume.path());
    let checkout = volume.path().join("locked");
    worktree(&repo, &checkout, "feature/locked");
    git_ok(&repo, &["worktree", "lock", checkout.to_str().unwrap()]);

    let found = find(volume.path(), &|_| {});
    let item = by_name(&found, "locked");
    assert_eq!(item.allowance, Allowance::Never);
    assert!(item.reason.as_deref().unwrap().contains("travada"));
    // A lock is git's own refusal: no opt-in passes it.
    assert!(remove(&checkout, OptIn::Definitive).is_err());
    assert!(checkout.exists());
}

#[test]
fn worktrees_with_initialized_submodules_need_the_definitive_opt_in() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let repo = repo_with_remote(volume.path());
    let checkout = volume.path().join("with-submodule");
    worktree(&repo, &checkout, "feature/submodule");
    let admin = linked_worktree_admin(&checkout).unwrap();
    // A linked worktree keeps its submodule git dirs below the admin dir; moving it would
    // destroy commits that exist nowhere else.
    fs::create_dir_all(admin.join("modules/lib")).unwrap();

    let found = find(volume.path(), &|_| {});
    let item = by_name(&found, "with-submodule");
    assert_eq!(item.allowance, Allowance::Definitive);
    assert!(item.reason.as_deref().unwrap().contains("submódulos"));
    let refused = remove(&checkout, OptIn::Local).unwrap_err();
    assert!(refused.contains("submódulos"), "{refused}");
    assert!(checkout.exists() && admin.join("modules/lib").exists());

    assert!(remove(&checkout, OptIn::Definitive).unwrap().freed > 0);
    assert!(!checkout.exists());
}

#[test]
fn declared_filter_detection_survives_an_equals_sign_in_the_subsection() {
    // `git config --list` prints the subsection verbatim, so `[filter "a=b"]` appears as
    // `filter.a=b.clean=...`; cutting the key at the first `=` would hide the command.
    assert!(declares_filter("local\tfilter.a=b.clean=echo x\n"));
    assert!(declares_filter("worktree\tfilter.x.smudge=y\n"));
    assert!(declares_filter("local\tfilter.a=b.process=z\n"));
    assert!(!declares_filter("global\tfilter.a=b.clean=x\n"));
    assert!(!declares_filter("local\tcore.editor=x\n"));
}

#[test]
fn repository_declared_filters_are_refused_without_running_them() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let repo = repo_with_remote(volume.path());
    let checkout = volume.path().join("filtered");
    worktree(&repo, &checkout, "feature/filtered");
    // If the check ever runs git status here, this command would leave a marker behind.
    git_ok(
        &checkout,
        &["config", "filter.evil.clean", "echo ran > filter-ran.txt"],
    );
    // A filter only runs for a file whose attributes select it; without this file the
    // assertion below would prove nothing.
    fs::write(checkout.join(".gitattributes"), "* filter=evil\n").unwrap();
    fs::write(checkout.join("tracked.txt"), "content\n").unwrap();
    git_ok(&checkout, &["add", ".gitattributes", "tracked.txt"]);
    git_ok(&checkout, &["commit", "-m", "attributes"]);
    let marker = checkout.join("filter-ran.txt");
    // Rewriting the file makes git convert it again, which is when the filter would run.
    fs::write(checkout.join("tracked.txt"), "changed content\n").unwrap();

    // `git add`/`commit` already ran the filter once: start the control from a clean slate.
    let _ = fs::remove_file(&marker);
    // Control: with the guard out of the way, `git status` really does run the filter.
    let status = Command::new("git")
        .arg("-C")
        .arg(&checkout)
        .args(["-c", "core.fsmonitor=false", "status"])
        .output()
        .unwrap();
    assert!(status.status.success());
    assert!(
        marker.exists(),
        "the filter must run when git status converts"
    );
    fs::remove_file(&marker).unwrap();

    let found = find(volume.path(), &|_| {});
    let item = by_name(&found, "filtered");
    assert_eq!(item.allowance, Allowance::Never);
    assert!(item.reason.as_deref().unwrap().contains("filtros"));
    // The filter would run during the removal check, so no opt-in may reach it.
    assert!(remove(&checkout, OptIn::Definitive).is_err());
    assert!(!marker.exists(), "the filter command must never run");
}

#[test]
fn removal_goes_to_the_trash_by_default() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let repo = repo_with_remote(volume.path());
    let checkout = volume.path().join("trash-me");
    worktree(&repo, &checkout, "feature/trash");
    let admin = linked_worktree_admin(&checkout).unwrap();

    let outcome = remove(&checkout, OptIn::Synced).unwrap();
    assert!(outcome.freed > 0);
    assert!(!checkout.exists(), "the checkout must leave the disk");
    assert!(!admin.exists(), "the git entry must not stay as a ghost");
}

#[test]
fn a_crafted_parent_dir_pointer_is_not_a_worktree() {
    let volume = tempfile::tempdir().unwrap();
    let checkout = volume.path().join("wt");
    fs::create_dir_all(&checkout).unwrap();
    // `..` would make the admin path resolve to the scanned folder itself.
    fs::write(checkout.join(".git"), "gitdir: ../worktrees/..\n").unwrap();
    fs::create_dir_all(volume.path().join("worktrees")).unwrap();
    fs::write(
        volume.path().join("worktrees/gitdir"),
        format!("{}\n", checkout.join(".git").display()),
    )
    .unwrap();

    assert!(linked_worktree_admin(&checkout).is_none());
    assert!(find(volume.path(), &|_| {}).is_empty());
    assert!(checkout.exists());
}

#[test]
fn relative_gitdir_pointers_are_still_worktrees() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let repo = repo_with_remote(volume.path());
    let checkout = volume.path().join("relative");
    // Git ≥ 2.48 can write `gitdir: ../../repo/.git/worktrees/<id>`; older versions ignore
    // the setting, and the test then has nothing to check.
    let output = Command::new("git")
        .arg("-C")
        .arg(&repo)
        .args([
            "-c",
            "worktree.useRelativePaths=true",
            "worktree",
            "add",
            "-b",
            "feature/relative",
            checkout.to_str().unwrap(),
        ])
        .output()
        .unwrap();
    if !output.status.success() {
        return;
    }
    let pointer = fs::read_to_string(checkout.join(".git")).unwrap();
    if !pointer.contains("..") {
        return;
    }

    let found = find(volume.path(), &|_| {});
    let item = by_name(&found, "relative");
    assert_eq!(item.branch, "feature/relative");
}

#[cfg(windows)]
#[test]
fn unc_and_device_paths_are_not_resolved() {
    let base = Path::new(r"C:\repo");
    assert!(resolve_local(base, r"\\attacker\share\worktrees\x").is_none());
    assert!(resolve_local(base, r"\\?\UNC\attacker\share\worktrees\x").is_none());
    assert!(resolve_local(base, r"C:\repo\.git\worktrees\x").is_some());
}

#[test]
fn submodules_and_crafted_pointers_are_not_worktrees() {
    let volume = tempfile::tempdir().unwrap();
    // A submodule stores its git dir under `.git/modules/`, never `.git/worktrees/`.
    let admin = volume.path().join("super/.git/modules/lib");
    fs::create_dir_all(&admin).unwrap();
    let checkout = volume.path().join("super/lib");
    fs::create_dir_all(&checkout).unwrap();
    let git_file = checkout.join(".git");
    fs::write(&git_file, format!("gitdir: {}\n", admin.display())).unwrap();
    fs::write(admin.join("gitdir"), format!("{}\n", git_file.display())).unwrap();

    // A `.git` file pointing into `worktrees/` whose admin dir points somewhere else is not
    // trusted: removing that metadata would hit another checkout.
    let other_admin = volume.path().join("other/.git/worktrees/fake");
    fs::create_dir_all(&other_admin).unwrap();
    let crafted = volume.path().join("crafted");
    fs::create_dir_all(&crafted).unwrap();
    fs::write(
        crafted.join(".git"),
        format!("gitdir: {}\n", other_admin.display()),
    )
    .unwrap();
    fs::write(
        other_admin.join("gitdir"),
        format!("{}\n", checkout.join(".git").display()),
    )
    .unwrap();

    let found = find(volume.path(), &|_| {});
    assert!(found.iter().all(|w| w.kind != "worktree"), "{found:?}");
    assert!(
        found.iter().all(|w| w.allowance != Allowance::Synced),
        "{found:?}"
    );
}

#[test]
fn a_stash_in_a_main_checkout_needs_the_local_opt_in() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let work = volume.path().join("work");
    fs::create_dir_all(&work).unwrap();
    let repo = repo_with_remote(&work);
    fs::write(repo.join("README.md"), "changed\n").unwrap();
    git_ok(&repo, &["stash", "push", "-m", "wip"]);
    let found = find(&work, &|_| {});
    let listed = by_name(&found, "repo");
    assert_eq!(listed.allowance, Allowance::Recoverable, "{listed:?}");
    assert!(listed.reason.as_deref().unwrap().contains("stash"));
    assert!(remove(&repo, OptIn::Synced).is_err());
}

#[test]
fn a_repository_is_offered_with_an_opt_in_when_a_branch_is_not_on_the_remote() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let work = volume.path().join("work");
    fs::create_dir_all(&work).unwrap();
    let repo = repo_with_remote(&work);
    // `repo_with_remote` also made the bare origin next to it; keep only repos in the search.
    let found = find(&work, &|_| {});
    let listed = by_name(&found, "repo");
    assert_eq!(listed.kind, "repository");
    assert_eq!(listed.allowance, Allowance::Synced, "{listed:?}");

    // A local branch that was never pushed: the whole `.git` goes to the trash on removal, so
    // a restore brings the branch back.
    git_ok(&repo, &["checkout", "-b", "wip"]);
    fs::write(repo.join("wip.txt"), "x\n").unwrap();
    git_ok(&repo, &["add", "."]);
    git_ok(&repo, &["commit", "-m", "wip"]);
    git_ok(&repo, &["checkout", "main"]);
    let found = find(&work, &|_| {});
    let listed = by_name(&found, "repo");
    assert_eq!(listed.allowance, Allowance::Recoverable);
    assert_eq!(listed.ahead, 1);
    assert!(listed.reason.as_deref().unwrap().contains("fora do remoto"));
    assert!(remove(&repo, OptIn::Synced).is_err());
    assert!(repo.exists());

    // Untracked files are the first thing the reason mentions, and are still recoverable.
    fs::write(repo.join("scratch.txt"), "x\n").unwrap();
    let found = find(&work, &|_| {});
    assert!(by_name(&found, "repo")
        .reason
        .as_deref()
        .unwrap()
        .contains("alteração local"));
    assert!(remove(&repo, OptIn::Synced).is_err());
    fs::remove_file(repo.join("scratch.txt")).unwrap();

    let outcome = remove(&repo, OptIn::Local).unwrap();
    assert!(outcome.freed > 0);
    assert!(!repo.exists(), "the repository must leave the disk");
}

/// A trailing space is part of a Unix path, not padding around git's output.
#[cfg(unix)]
#[test]
fn a_trailing_space_in_a_checkout_path_is_part_of_the_path() {
    if !available() {
        return;
    }
    for suffix in ["", " "] {
        let volume = tempfile::tempdir().unwrap();
        let repo = volume.path().join(format!("repo{suffix}"));
        fs::create_dir_all(&repo).unwrap();
        let origin = volume.path().join("origin.git");
        git_ok(volume.path(), &["init", "--bare", origin.to_str().unwrap()]);
        git_ok(volume.path(), &["init", repo.to_str().unwrap()]);
        fs::write(repo.join("README.md"), "main\n").unwrap();
        git_ok(&repo, &["add", "."]);
        git_ok(&repo, &["commit", "-m", "initial"]);
        git_ok(
            &repo,
            &["remote", "add", "origin", origin.to_str().unwrap()],
        );
        git_ok(&repo, &["push", "-u", "origin", "main"]);

        let wt = volume.path().join(format!("wt{suffix}"));
        worktree(&repo, &wt, "feature/x");
        git_ok(&wt, &["push", "-u", "origin", "feature/x"]);

        // The main checkout holds linked worktrees, so it is `Definitive`; the linked one is synced.
        let found = find(volume.path(), &|_| {});
        let repo_item = by_name(&found, &format!("repo{suffix}"));
        let wt_item = by_name(&found, &format!("wt{suffix}"));
        assert_eq!(
            (repo_item.allowance, wt_item.allowance),
            (Allowance::Definitive, Allowance::Synced),
            "suffix {suffix:?}: repo {:?}, wt {:?}",
            repo_item.reason,
            wt_item.reason
        );
    }
}

#[test]
fn a_stash_in_a_main_checkout_is_not_counted_as_local_commits() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    let work = volume.path().join("work");
    fs::create_dir_all(&work).unwrap();
    let repo = repo_with_remote(&work);

    // A stash adds a stash commit and an index commit under refs/stash; neither is a local
    // commit, so they must not be reported as unpushed work (the stash hold covers them).
    fs::write(repo.join("README.md"), "changed\n").unwrap();
    git_ok(&repo, &["stash", "push", "-m", "wip"]);
    let found = find(&work, &|_| {});
    let listed = by_name(&found, "repo");
    assert_eq!(listed.ahead, 0, "{listed:?}");
    assert!(!listed
        .reason
        .as_deref()
        .unwrap_or_default()
        .contains("fora do remoto"));
}

#[test]
fn the_cap_applies_after_the_removable_first_sort() {
    if !available() {
        return;
    }
    let volume = tempfile::tempdir().unwrap();
    // An empty `.git` directory is refused by git, and these names sort before the repository.
    for i in 0..=MAX_ITEMS {
        fs::create_dir_all(volume.path().join(format!("a{i:03}")).join(".git")).unwrap();
    }
    let base = volume.path().join("zz");
    fs::create_dir(&base).unwrap();
    repo_with_remote(&base);

    let found = find(volume.path(), &|_| {});
    assert_eq!(found.len(), MAX_ITEMS);
    let listed = by_name(&found, "repo");
    assert_eq!(listed.allowance, Allowance::Synced);
    assert_eq!(found[0].allowance, Allowance::Synced);
}
