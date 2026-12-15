use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use rayon::prelude::*;

use crate::lockers;
use crate::scan::is_link;

pub struct Removal {
    pub result: Result<(), String>,
    /// Inside another target of the same request: it went with that one and frees nothing itself.
    pub nested: bool,
}

/// Removes guarded paths: one Recycle Bin batch, or a parallel permanent delete.
pub fn remove_all(targets: &[PathBuf], permanent: bool) -> Vec<Removal> {
    let parents = parents(targets);
    let tops: Vec<&Path> = targets
        .iter()
        .zip(&parents)
        .filter(|(_, p)| p.is_none())
        .map(|(t, _)| t.as_path())
        .collect();
    let results = if permanent {
        tops.par_iter()
            .map(|p| remove_permanent(p).map_err(|e| e.to_string()))
            .collect()
    } else {
        trash_batch(
            &tops,
            |b| trash::delete_all(b).map_err(|e| e.to_string()),
            |p| trash::delete(p).map_err(|e| trash_reason(p, &e)),
        )
    };
    let mut own: Vec<Option<Result<(), String>>> = vec![None; targets.len()];
    let top_idx = parents.iter().enumerate().filter(|(_, p)| p.is_none());
    for ((i, _), r) in top_idx.zip(results) {
        own[i] = Some(r.map_err(|e| format!("não foi possível remover: {e}")));
    }
    parents
        .iter()
        .enumerate()
        .map(|(i, p)| Removal {
            // Sem panic se a contagem divergir (defesa contra regressão em
            // `trash_batch`/`par_iter`): vira um erro tratado por item (#83).
            result: own[p.unwrap_or(i)]
                .clone()
                .unwrap_or_else(|| Err("não foi possível remover: resultado ausente".into())),
            nested: p.is_some(),
        })
        .collect()
}

/// Index of the target that already contains each one; duplicates count as nested in the first.
fn parents(targets: &[PathBuf]) -> Vec<Option<usize>> {
    let mut order: Vec<usize> = (0..targets.len()).collect();
    // Component-wise order puts every descendant right after its ancestor.
    order.sort_by(|&a, &b| targets[a].cmp(&targets[b]));
    let mut out = vec![None; targets.len()];
    let mut top: Option<usize> = None;
    for i in order {
        match top {
            Some(t) if targets[i].starts_with(&targets[t]) => out[i] = Some(t),
            _ => top = Some(i),
        }
    }
    out
}

/// One shell operation for the whole batch (one per path costs ~20 ms each on Windows).
fn trash_batch(
    paths: &[&Path],
    batch: impl FnOnce(&[&Path]) -> Result<(), String>,
    single: impl Fn(&Path) -> Result<(), String>,
) -> Vec<Result<(), String>> {
    if paths.is_empty() {
        return Vec::new();
    }
    // The batch error names no path, so whatever is still on disk is retried alone for its own error.
    let _ = batch(paths);
    paths
        .iter()
        .map(|p| if gone(p) { Ok(()) } else { single(p) })
        .collect()
}

fn gone(p: &Path) -> bool {
    matches!(fs::symlink_metadata(p), Err(e) if e.kind() == io::ErrorKind::NotFound)
}

/// Trashes a batch. When the shell reports a failure, each path is retried alone to learn its own
/// error (a batch error names no path). Used by cache cleaning, which removes one directory at a
/// time instead of paying one shell operation per entry.
pub(crate) fn trash_paths(paths: &[PathBuf]) -> Vec<Result<(), String>> {
    let refs: Vec<&Path> = paths.iter().map(|p| p.as_path()).collect();
    trash_spilling(
        &refs,
        &|b| trash::delete_all(b).map_err(|e| e.to_string()),
        &|p| trash::delete(p).map_err(|e| trash_reason(p, &e)),
    )
}

type Batch<'a> = &'a dyn Fn(&[&Path]) -> Result<(), String>;
type Single<'a> = &'a dyn Fn(&Path) -> Result<(), String>;

/// The trash moves a folder as one unit, so one file in use inside it kept every sibling back.
/// A refused folder is opened and its entries trashed instead; only what is locked stays.
fn trash_spilling(paths: &[&Path], batch: Batch, single: Single) -> Vec<Result<(), String>> {
    trash_batch(paths, batch, |p| {
        single(p).or_else(|err| {
            let meta = fs::symlink_metadata(p).map_err(|_| err.clone())?;
            if !meta.is_dir() || is_link(&meta) {
                return Err(err);
            }
            let children: Vec<PathBuf> = fs::read_dir(p)
                .map_err(|_| err.clone())?
                .flatten()
                .map(|e| e.path())
                .collect();
            let refs: Vec<&Path> = children.iter().map(|c| c.as_path()).collect();
            let left = trash_spilling(&refs, batch, single);
            // The entry that stayed explains the folder better (it names the file and who holds it).
            match left.into_iter().find_map(Result::err) {
                Some(inner) => Err(inner),
                // Every entry went: whatever blocked the folder was inside it, so the empty shell can go too.
                None => single(p),
            }
        })
    })
}

/// Windows paths the Recycle Bin can still hold (MAX_PATH minus the terminator).
const RECYCLE_MAX_PATH: usize = 259;

/// A Portuguese reason for a path the trash refused. On Windows the shell answers a refusal with a
/// bare "Some operations were aborted" (the confirmation it would show is suppressed), so the cause
/// is guessed from what can be checked: path length, a file held open, or the bin itself.
fn trash_reason(path: &Path, err: &trash::Error) -> String {
    let aborted =
        matches!(err, trash::Error::Unknown { description } if description.contains("aborted"));
    if !aborted {
        return format!(
            "{err} (se este disco não tem Lixeira, marque \"Excluir permanentemente\")"
        );
    }
    let held = held_by(path);
    let cause = if path.as_os_str().len() > RECYCLE_MAX_PATH {
        "o caminho é longo demais para a Lixeira".to_string()
    } else if let Some(who) = held {
        format!("{} está aberto em {who}", path.display())
    } else if in_use(path) {
        "o arquivo está aberto em outro programa".to_string()
    } else {
        "a Lixeira recusou o item (em uso, grande demais para a Lixeira ou disco sem Lixeira)"
            .to_string()
    };
    format!("{cause}; feche os programas e tente de novo, ou marque \"Excluir permanentemente\"")
}

/// The programs holding a file open, ready for a reason; folders cannot be asked.
fn held_by(path: &Path) -> Option<String> {
    if path.is_file() {
        lockers::describe(&lockers::holders(path))
    } else {
        None
    }
}

/// A failed file removal, in Portuguese and naming who holds the file when it is in use, instead
/// of the raw "(os error 32)" the report used to show.
fn explain(path: &Path, err: io::Error) -> io::Error {
    // Sharing violation, or access denied (a running program's own executable). The codes are
    // Windows': on unix 32 and 5 mean EPIPE and EIO.
    if !cfg!(windows) || !matches!(err.raw_os_error(), Some(32 | 5)) {
        return err;
    }
    let who = match held_by(path) {
        Some(who) => who,
        None if err.raw_os_error() == Some(32) => "outro programa".to_string(),
        None => return err,
    };
    io::Error::new(
        err.kind(),
        format!("{} está aberto em {who}", path.display()),
    )
}

/// A file another process holds without share-delete (Windows sharing violation).
#[cfg(windows)]
fn in_use(path: &Path) -> bool {
    use std::os::windows::fs::OpenOptionsExt;
    const ERROR_SHARING_VIOLATION: i32 = 32;
    path.is_file()
        && matches!(
            fs::OpenOptions::new().read(true).share_mode(0).open(path),
            Err(e) if e.raw_os_error() == Some(ERROR_SHARING_VIOLATION)
        )
}

#[cfg(not(windows))]
fn in_use(_: &Path) -> bool {
    false
}

/// Removes one path for good: a directory tree, a directory link, or a file.
pub(crate) fn remove_permanent(path: &Path) -> io::Result<()> {
    let meta = fs::symlink_metadata(path)?;
    if meta.is_dir() && !is_link(&meta) {
        remove_tree(path)
    } else if meta.is_dir() {
        fs::remove_dir(path)
    } else {
        fs::remove_file(path).map_err(|e| explain(path, e))
    }
}

/// Removes a link itself (file or directory flavor), never what it points to.
pub(crate) fn remove_link(path: &Path) -> io::Result<()> {
    // The link was validated earlier; it may have been replaced by a regular file since.
    if !crate::scan::is_link(&fs::symlink_metadata(path)?) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "não é mais um link",
        ));
    }
    fs::remove_file(path).or_else(|_| fs::remove_dir(path))
}

/// Fans out one level so a single huge folder (node_modules) still uses every core.
pub fn remove_tree(dir: &Path) -> io::Result<()> {
    // Revalida na hora de apagar (#83 TOCTOU): o guard aprovou este caminho
    // antes, mas ele pode ter sido trocado por um link desde então.
    let meta = fs::symlink_metadata(dir)?;
    if is_link(&meta) || !meta.is_dir() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "não é mais uma pasta comum",
        ));
    }
    let entries: Vec<fs::DirEntry> = fs::read_dir(dir)?.collect::<io::Result<_>>()?;
    // Every entry is tried: one locked file must not stop its removable siblings.
    let results: Vec<io::Result<()>> = entries.par_iter().map(remove_entry).collect();
    results.into_iter().collect::<io::Result<()>>()?;
    fs::remove_dir(dir)
}

fn remove_entry(e: &fs::DirEntry) -> io::Result<()> {
    let path = e.path();
    let kind = e.file_type()?;
    if kind.is_dir() {
        // Revalida antes de recursar (#83 TOCTOU): trocado por link desde a
        // listagem, o alvo é o link em si, nunca o que ele aponta.
        let meta = fs::symlink_metadata(&path)?;
        if is_link(&meta) {
            return fs::remove_file(&path).or_else(|_| fs::remove_dir(&path));
        }
        // std never follows links or junctions below this point.
        fs::remove_dir_all(path)
    } else if kind.is_symlink() {
        // A directory link needs remove_dir; neither call ever recurses.
        fs::remove_file(&path).or_else(|_| fs::remove_dir(&path))
    } else {
        fs::remove_file(&path).map_err(|e| explain(&path, e))
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::cell::RefCell;

    fn tree(root: &Path) {
        for d in ["a/x", "a/y", "b"] {
            fs::create_dir_all(root.join(d)).unwrap();
        }
        for f in ["a/x/1.bin", "a/y/2.bin", "a/3.bin", "b/4.bin", "5.bin"] {
            fs::write(root.join(f), b"data").unwrap();
        }
    }

    #[test]
    fn permanent_removes_folders_files_and_nested_picks_once() {
        let tmp = tempfile::tempdir().unwrap();
        tree(tmp.path());
        let t = |p: &str| tmp.path().join(p);
        let targets = [t("a/x"), t("a"), t("5.bin"), t("a"), t("b")];
        let out = remove_all(&targets, true);
        assert!(out.iter().all(|r| r.result.is_ok()));
        // a/x and the repeated a ride on the first a: counting them again would inflate "freed".
        assert_eq!(
            out.iter().map(|r| r.nested).collect::<Vec<_>>(),
            [true, false, false, true, false]
        );
        assert_eq!(fs::read_dir(tmp.path()).unwrap().count(), 0);
    }

    #[test]
    fn nested_pick_shares_its_parent_failure() {
        let tmp = tempfile::tempdir().unwrap();
        let missing = tmp.path().join("gone");
        let out = remove_all(&[missing.join("child"), missing], true);
        assert!(out[0].nested);
        assert!(out[0].result.is_err() && out[1].result.is_err());
    }

    #[test]
    fn sibling_with_shared_prefix_is_not_nested() {
        let targets = [
            PathBuf::from("/r/ab"),
            PathBuf::from("/r/a"),
            PathBuf::from("/r/a/b"),
        ];
        assert_eq!(parents(&targets), [None, None, Some(1)]);
    }

    #[test]
    fn failed_batch_retries_only_what_is_still_on_disk() {
        let tmp = tempfile::tempdir().unwrap();
        let (done, stuck) = (tmp.path().join("done"), tmp.path().join("stuck"));
        fs::write(&stuck, b"x").unwrap();
        let retried = RefCell::new(Vec::new());
        let out = trash_batch(
            &[done.as_path(), stuck.as_path()],
            |_| Err("Some operations were aborted".into()),
            |p| {
                retried.borrow_mut().push(p.to_path_buf());
                Err("in use".into())
            },
        );
        assert_eq!(out, [Ok(()), Err("in use".into())]);
        assert_eq!(retried.into_inner(), [stuck]);
    }

    #[test]
    fn successful_batch_still_reports_what_the_shell_skipped() {
        let tmp = tempfile::tempdir().unwrap();
        let kept = tmp.path().join("kept");
        fs::write(&kept, b"x").unwrap();
        let out = trash_batch(&[kept.as_path()], |_| Ok(()), |_| Err("skipped".into()));
        assert_eq!(out, [Err("skipped".into())]);
    }

    #[test]
    fn a_locked_file_keeps_only_itself_out_of_the_trash() {
        let tmp = tempfile::tempdir().unwrap();
        let cache = tmp.path().join("cache");
        let locked = cache.join("sub").join("locked.tmp");
        fs::create_dir_all(locked.parent().unwrap()).unwrap();
        fs::write(&locked, b"x").unwrap();
        for i in 0..20 {
            fs::write(cache.join(format!("ok{i}.tmp")), b"x").unwrap();
            fs::write(cache.join("sub").join(format!("ok{i}.tmp")), b"x").unwrap();
        }
        // Like the shell: a folder holding the locked file is refused whole, anything else moves.
        let blocked = |p: &Path| locked.starts_with(p);
        let take = |p: &Path| -> Result<(), String> {
            if blocked(p) {
                return Err("in use".into());
            }
            remove_permanent(p).map_err(|e| e.to_string())
        };
        let batch = |b: &[&Path]| -> Result<(), String> {
            let mut out = Ok(());
            for p in b {
                if take(p).is_err() {
                    out = Err("Some operations were aborted".into());
                }
            }
            out
        };
        let out = trash_spilling(&[cache.as_path()], &batch, &take);
        assert_eq!(
            out,
            [Err("in use".into())],
            "the folder is still reported as kept"
        );
        let left: Vec<PathBuf> = walk(&cache);
        assert_eq!(
            left,
            [locked],
            "every sibling of the locked file must still go"
        );
    }

    #[test]
    fn a_refused_folder_with_nothing_locked_inside_is_trashed_once_empty() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("dir");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("a.tmp"), b"x").unwrap();
        let refused = RefCell::new(false);
        let take = |p: &Path| -> Result<(), String> {
            // The folder is refused the first time only (the shell gave up while it was full).
            if p == dir && !refused.replace(true) {
                return Err("aborted".into());
            }
            remove_permanent(p).map_err(|e| e.to_string())
        };
        let out = trash_spilling(&[dir.as_path()], &|_| Err("aborted".into()), &take);
        assert_eq!(out, [Ok(())]);
        assert!(!dir.exists());
    }

    #[test]
    fn a_refused_folder_reports_the_entry_that_stayed() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("dir");
        let locked = dir.join("held.log");
        fs::create_dir_all(&dir).unwrap();
        fs::write(&locked, b"x").unwrap();
        let take = |p: &Path| -> Result<(), String> {
            match p {
                p if p == locked => Err("held.log está aberto em Editor".into()),
                p if p == dir => Err("a Lixeira recusou o item".into()),
                p => remove_permanent(p).map_err(|e| e.to_string()),
            }
        };
        let out = trash_spilling(&[dir.as_path()], &|_| Err("aborted".into()), &take);
        // The folder's own refusal says nothing about which file or program to close.
        assert_eq!(out, [Err("held.log está aberto em Editor".into())]);
    }

    fn walk(dir: &Path) -> Vec<PathBuf> {
        let mut files = Vec::new();
        for e in fs::read_dir(dir).unwrap().flatten() {
            if e.file_type().unwrap().is_dir() {
                files.extend(walk(&e.path()));
            } else {
                files.push(e.path());
            }
        }
        files
    }

    #[test]
    fn an_aborted_trash_gets_a_portuguese_reason() {
        let aborted = trash::Error::Unknown {
            description: "Some operations were aborted".into(),
        };
        let long = PathBuf::from("x".repeat(RECYCLE_MAX_PATH + 1));
        assert!(trash_reason(&long, &aborted).starts_with("o caminho é longo demais"));
        let short = trash_reason(Path::new("missing"), &aborted);
        assert!(short.starts_with("a Lixeira recusou o item"), "{short}");
        assert!(!short.contains("aborted"));
        assert!(short.contains("Excluir permanentemente"));
    }

    #[test]
    fn remove_tree_drops_links_without_touching_their_target() {
        let tmp = tempfile::tempdir().unwrap();
        let (outside, dir) = (tmp.path().join("outside"), tmp.path().join("dir"));
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("keep.txt"), b"x").unwrap();
        fs::create_dir_all(dir.join("sub")).unwrap();
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&outside, dir.join("link")).unwrap();
            std::os::unix::fs::symlink(&outside, dir.join("sub/link")).unwrap();
        }
        #[cfg(windows)]
        for link in [dir.join("link"), dir.join("sub").join("link")] {
            // Junctions need no admin rights, unlike symlinks.
            let ok = std::process::Command::new("cmd")
                .args(["/C", "mklink", "/J"])
                .arg(&link)
                .arg(&outside)
                .output()
                .unwrap()
                .status
                .success();
            assert!(ok);
        }
        remove_tree(&dir).unwrap();
        assert!(!dir.exists());
        assert!(outside.join("keep.txt").exists());
    }

    #[test]
    fn remove_tree_refuses_a_link_root() {
        // TOCTOU (#83): a pasta aprovada foi trocada por um link — a árvore
        // apontada não pode ser apagada pela revalidação da raiz.
        let tmp = tempfile::tempdir().unwrap();
        let (outside, link) = (tmp.path().join("outside"), tmp.path().join("link"));
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("keep.txt"), b"x").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, &link).unwrap();
        #[cfg(windows)]
        {
            let ok = std::process::Command::new("cmd")
                .args(["/C", "mklink", "/J"])
                .arg(&link)
                .arg(&outside)
                .output()
                .unwrap()
                .status
                .success();
            assert!(ok);
        }
        assert!(remove_tree(&link).is_err());
        assert!(outside.join("keep.txt").exists());
    }

    #[test]
    fn remove_link_never_deletes_a_regular_file() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("replaced.txt");
        fs::write(&file, b"user work").unwrap();
        assert!(remove_link(&file).is_err(), "a regular file is not a link");
        assert_eq!(fs::read(&file).unwrap(), b"user work");
    }

    /// Keeps `dir/inner.txt` undeletable while alive: an open handle without share-delete on
    /// Windows, a read-only folder on Unix.
    pub(crate) struct Lock {
        #[cfg(windows)]
        _file: fs::File,
        #[cfg(unix)]
        dir: PathBuf,
    }

    /// Root ignores the read-only folder a Unix lock relies on, so a lock proves nothing there.
    pub(crate) fn lock_blocks_removal() -> bool {
        let tmp = tempfile::tempdir().unwrap();
        let probe = tmp.path().join("probe");
        fs::create_dir_all(&probe).unwrap();
        fs::write(probe.join("inner.txt"), b"x").unwrap();
        let lock = Lock::new(&probe);
        let blocked = fs::remove_dir_all(&probe).is_err();
        drop(lock);
        blocked
    }

    impl Lock {
        pub(crate) fn new(dir: &Path) -> Self {
            #[cfg(windows)]
            {
                use std::os::windows::fs::OpenOptionsExt;
                // FILE_SHARE_READ only: deleting the file while this handle is open fails.
                let file = fs::OpenOptions::new()
                    .read(true)
                    .share_mode(1)
                    .open(dir.join("inner.txt"))
                    .unwrap();
                Self { _file: file }
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(dir, fs::Permissions::from_mode(0o555)).unwrap();
                Self {
                    dir: dir.to_path_buf(),
                }
            }
        }
    }

    #[cfg(unix)]
    impl Drop for Lock {
        fn drop(&mut self) {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&self.dir, fs::Permissions::from_mode(0o755));
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_file_in_use_is_reported_in_portuguese_without_the_os_code() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(tmp.path().join("inner.txt"), b"x").unwrap();
        let lock = Lock::new(tmp.path());
        let err = remove_permanent(&tmp.path().join("inner.txt")).unwrap_err();
        drop(lock);
        let text = err.to_string();
        assert!(text.contains("está aberto em"), "{text}");
        assert!(!text.contains("os error"), "{text}");
    }

    #[test]
    fn remove_tree_keeps_removing_siblings_after_a_locked_entry() {
        let tmp = tempfile::tempdir().unwrap();
        let (dir, locked) = (
            tmp.path().join("dir"),
            tmp.path().join("dir").join("locked"),
        );
        fs::create_dir_all(&locked).unwrap();
        fs::write(locked.join("inner.txt"), b"x").unwrap();
        // Many siblings: rayon may stop handing out work once one entry fails.
        for i in 0..500 {
            fs::write(dir.join(format!("ok{i}.txt")), b"x").unwrap();
        }
        let lock = Lock::new(&locked);
        let result = remove_tree(&dir);
        drop(lock);
        assert!(result.is_err(), "a locked entry must be reported");
        let left = (0..500)
            .filter(|i| dir.join(format!("ok{i}.txt")).exists())
            .count();
        assert_eq!(left, 0, "every removable sibling must still go");
        assert!(
            locked.join("inner.txt").exists(),
            "the locked file must stay"
        );
    }
}
