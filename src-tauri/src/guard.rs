use std::path::{Component, Path, PathBuf};

/// Everything a deletion request must pass: the webview is not trusted to send sane paths.
pub fn check(target: &Path, allowed_roots: &[PathBuf]) -> Result<PathBuf, String> {
    let canon = validated(target, allowed_roots)?;
    if is_protected(&canon) {
        return Err("pasta protegida do sistema".into());
    }
    // Remove exactly what was validated, not the raw input.
    Ok(canon)
}

/// A cache location a reviewed definition pointed at (`junk_defs`). Those legitimately live inside
/// `%SystemRoot%` and `%ProgramData%` — trees `check` refuses whole — so only the OS-tree rule is
/// relaxed. Links, traversal, paths outside the analysed root, drive-root OS entries and the user's
/// known folders are still refused.
pub fn check_reviewed_cache(target: &Path, allowed_roots: &[PathBuf]) -> Result<PathBuf, String> {
    let canon = validated(target, allowed_roots)?;
    if Protection::new().is_user_protected(&canon) {
        return Err("pasta protegida do sistema".into());
    }
    Ok(canon)
}

/// Shared front half of both checks: the request's own sanity, canonical form and containment.
fn validated(target: &Path, allowed_roots: &[PathBuf]) -> Result<PathBuf, String> {
    if !target.is_absolute()
        || target
            .components()
            .any(|c| matches!(c, Component::ParentDir))
    {
        return Err("caminho inválido".into());
    }
    let meta =
        std::fs::symlink_metadata(target).map_err(|_| "caminho não existe mais".to_string())?;
    if crate::scan::is_link(&meta) {
        // Deleting through a link would hit whatever it points to, not what the user saw.
        return Err("atalhos e links não são excluídos".into());
    }
    let canon = dunce(target).map_err(|_| "caminho não existe mais".to_string())?;
    let inside = allowed_roots
        .iter()
        .filter_map(|r| dunce(r).ok())
        .any(|root| contains_path(&root, &canon) && canon != root);
    if !inside {
        return Err("fora da área analisada".into());
    }
    Ok(canon)
}

/// A dangling link directly or deeply inside `root`. The link is judged by where it *lives* (its
/// parent is canonicalized), never by what it points to, which no longer exists.
pub fn check_dangling_link(link: &Path, root: &Path) -> Result<(), String> {
    if link.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("caminho inválido".into());
    }
    if !crate::empty::is_dangling(link) {
        return Err("o link não está mais quebrado".into());
    }
    let parent = link.parent().ok_or("caminho inválido")?;
    let (parent, root) = (
        dunce(parent).map_err(|_| "caminho não existe mais".to_string())?,
        dunce(root).map_err(|_| "pasta não encontrada".to_string())?,
    );
    if !contains_path(&root, &parent) {
        return Err("fora da área analisada".into());
    }
    if Protection::new().holds_os_links(&parent) {
        return Err("pasta protegida do sistema".into());
    }
    Ok(())
}

pub(crate) fn dunce(p: &Path) -> std::io::Result<PathBuf> {
    let c = p.canonicalize()?;
    // Strip the Windows verbatim prefix so comparisons against plain paths work.
    let s = c.to_string_lossy();
    Ok(match s.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC") => PathBuf::from(rest),
        _ => c,
    })
}

/// `path` é igual a `container` ou está dentro dele. No Windows a comparação é
/// case-insensitive (`C:\WINDOWS` casa com `C:\Windows`): o `starts_with` de
/// `Path` é case-sensitive e `%SystemRoot%` pode vir em qualquer caixa (#83).
fn contains_path(container: &Path, path: &Path) -> bool {
    #[cfg(windows)]
    {
        // Normaliza separadores: entradas como `.config/gcloud` misturam `/` com `\`.
        let c = container
            .to_string_lossy()
            .to_lowercase()
            .replace('/', "\\");
        let c = c.trim_end_matches('\\');
        let p = path.to_string_lossy().to_lowercase().replace('/', "\\");
        p == c || p.starts_with(&format!("{c}\\"))
    }
    #[cfg(not(windows))]
    {
        path.starts_with(container)
    }
}

/// OS-owned entries at a drive root: paging, hibernation, restore points, the Recycle Bin.
const DRIVE_ROOT_SYSTEM: &[&str] = &[
    "pagefile.sys",
    "hiberfil.sys",
    "swapfile.sys",
    "dumpstack.log",
    "dumpstack.log.tmp",
    "system volume information",
    "$recycle.bin",
    "$windows.~bt",
    "$winreagent",
    "recovery",
    "boot",
    "efi",
    "config.msi",
];

/// OS-owned entry at a drive root, or anything inside it: `C:\$Recycle.Bin\<sid>\file` is as
/// much the system's as `C:\$Recycle.Bin` itself.
fn at_protected_drive_entry(p: &Path) -> bool {
    let Some(root) = p.ancestors().last() else {
        return true;
    };
    let Ok(rest) = p.strip_prefix(root) else {
        return false;
    };
    rest.components()
        .next()
        .and_then(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().to_lowercase()),
            _ => None,
        })
        .is_some_and(|n| DRIVE_ROOT_SYSTEM.contains(&n.as_str()))
}

/// The protected-path rules, with the (filesystem-touching) directory lookups done once. A scan of
/// a whole drive feeds millions of paths through this; recomputing them per path would be I/O bound.
pub struct Protection {
    exact: Vec<PathBuf>,
    system: Vec<PathBuf>,
}

impl Protection {
    pub fn new() -> Self {
        let exact = [
            dirs::home_dir(),
            dirs::desktop_dir(),
            dirs::document_dir(),
            dirs::download_dir(),
            dirs::picture_dir(),
            dirs::audio_dir(),
            dirs::video_dir(),
        ]
        .into_iter()
        .flatten()
        .filter_map(|d| dunce(&d).ok())
        // Ancestors too: deleting `~/.config` would take `~/.config/gh` with it.
        .chain(credential_dirs())
        .collect();
        Self {
            exact,
            // Credential stores stay protected even when a scan root contains them. Each entry is
            // also kept in canonical form: `%SystemRoot%` is often `D:\WINDOWS` while the disk says
            // `D:\Windows`, and macOS `/etc` is really `/private/etc`.
            system: system_dirs()
                .into_iter()
                .chain(credential_dirs())
                .flat_map(|d| {
                    let canon = dunce(&d).ok().filter(|c| c != &d);
                    std::iter::once(d).chain(canon)
                })
                .collect(),
        }
    }

    pub fn is_protected(&self, p: &Path) -> bool {
        self.is_user_protected(p) || self.is_system(p)
    }

    /// What belongs to the person rather than to the OS: the volume root, the OS-owned entries at a
    /// drive root, the known folders and the credential stores (each with its ancestors). A
    /// reviewed cache may live inside `%SystemRoot%`, but never inside these.
    pub fn is_user_protected(&self, p: &Path) -> bool {
        // A volume root itself is never deletable.
        if p.parent().is_none() {
            return true;
        }
        if at_protected_drive_entry(p) {
            return true;
        }
        // The known folders themselves, and anything that contains them (home, C:\).
        self.exact.iter().any(|d| contains_path(p, d))
    }

    /// Where a dangling link is not the user's to remove: OS and credential trees and the volume root.
    /// Home, Documents and the like are fine: only the link goes, never the folder holding it.
    pub fn holds_os_links(&self, parent: &Path) -> bool {
        parent.parent().is_none() || self.is_system(parent)
    }

    /// Folders below a search root whose content belongs to programs: tool metadata (`.git`,
    /// `.cache`), application data, OS and credential trees. Taking a "duplicate" library or a
    /// browser's lock link out of them breaks the program, so the searches never enter.
    pub fn is_program_owned(&self, dir: &Path) -> bool {
        dir.file_name()
            .is_some_and(|n| n.to_string_lossy().starts_with('.'))
            || crate::category::app_data_below(false, dir)
            || self.is_system(dir)
    }

    /// OS and credential trees must not be explored for project cleanup.
    pub fn is_system(&self, p: &Path) -> bool {
        at_protected_drive_entry(p) || self.system.iter().any(|d| contains_path(d, p))
    }
}

impl Default for Protection {
    fn default() -> Self {
        Self::new()
    }
}

pub fn is_protected(p: &Path) -> bool {
    Protection::new().is_protected(p)
}

fn credential_dirs() -> Vec<PathBuf> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    let home = dunce(&home).unwrap_or(home);
    [
        ".ssh",
        ".gnupg",
        ".aws",
        ".azure",
        ".kube",
        ".docker",
        ".terraform.d",
        ".config/gcloud",
        ".config/gh",
        ".config/rclone",
        ".config/Code",
        ".local/share/keyrings",
        ".git-credentials",
        ".npmrc",
        ".netrc",
    ]
    .iter()
    .map(|rel| home.join(rel))
    .collect()
}

fn system_dirs() -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        let mut v: Vec<PathBuf> = [
            "SystemRoot",
            "ProgramFiles",
            "ProgramFiles(x86)",
            "ProgramData",
        ]
        .iter()
        .filter_map(|k| std::env::var_os(k).map(PathBuf::from))
        .collect();
        v.push(PathBuf::from(r"C:\Windows"));
        v
    }
    #[cfg(not(windows))]
    {
        #[allow(unused_mut)] // mut só é necessário no Linux (extend cfg abaixo)
        let mut v: Vec<PathBuf> = [
            "/System",
            "/usr",
            "/bin",
            "/sbin",
            "/etc",
            "/opt",
            "/snap",
            "/lib",
            "/lib64",
            "/boot",
            "/dev",
            "/proc",
            "/sys",
            "/Library",
            "/Applications",
            "/private/var/db",
        ]
        .iter()
        .map(PathBuf::from)
        .collect();
        // Só no Linux: no macOS `/var` é `/private/var`, que contém as pastas
        // temporárias por usuário (`/var/folders/…`) — proteger `/var` lá
        // recusaria qualquer limpeza sob o $TMPDIR do sistema.
        #[cfg(target_os = "linux")]
        v.extend(["/var", "/root", "/srv", "/run"].iter().map(PathBuf::from));
        v
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_children_of_root_only() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().to_path_buf();
        let child = root.join("node_modules");
        std::fs::create_dir(&child).unwrap();
        assert!(check(&child, std::slice::from_ref(&root)).is_ok());
        // The scan root itself is never deletable.
        assert!(check(&root, std::slice::from_ref(&root)).is_err());
    }

    #[test]
    fn rejects_traversal_and_outside_paths() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("a");
        std::fs::create_dir(&root).unwrap();
        let sneaky = root.join("..").join("a");
        assert_eq!(
            check(&sneaky, std::slice::from_ref(&root)).unwrap_err(),
            "caminho inválido"
        );
        let other = tempfile::tempdir().unwrap();
        assert_eq!(
            check(other.path(), &[root]).unwrap_err(),
            "fora da área analisada"
        );
    }

    #[test]
    fn rejects_relative_and_missing() {
        let tmp = tempfile::tempdir().unwrap();
        let roots = [tmp.path().to_path_buf()];
        assert!(check(Path::new("relative/x"), &roots).is_err());
        assert!(check(&tmp.path().join("ghost"), &roots).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn links_are_refused_even_inside_the_root() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("root");
        let outside = tmp.path().join("outside");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("link")).unwrap();
        assert_eq!(
            check(&root.join("link"), std::slice::from_ref(&root)).unwrap_err(),
            "atalhos e links não são excluídos"
        );
    }

    #[test]
    fn home_and_its_ancestors_are_protected() {
        let home = dunce(&dirs::home_dir().unwrap()).unwrap();
        assert!(is_protected(&home));
        assert!(is_protected(home.parent().unwrap()));
        #[cfg(windows)]
        assert!(is_protected(Path::new(r"C:\Windows\System32")));
    }

    #[test]
    fn credential_stores_are_protected_even_inside_a_scan_root() {
        let home = dunce(&dirs::home_dir().unwrap()).unwrap();
        assert!(is_protected(&home.join(".ssh")));
        assert!(is_protected(&home.join(".ssh").join("id_ed25519")));
        assert!(is_protected(&home.join(".aws").join("credentials")));
        assert!(is_protected(&home.join(".config").join("gcloud")));
        assert!(is_protected(
            &home.join(".terraform.d").join("credentials.tfrc.json")
        ));
        assert!(is_protected(
            &home.join(".config").join("rclone").join("rclone.conf")
        ));
        assert!(is_protected(
            &home.join(".config").join("Code").join("User")
        ));
        assert!(is_protected(
            &home
                .join(".local")
                .join("share")
                .join("keyrings")
                .join("login.keyring")
        ));
        // The ancestor holds the credential store, so deleting it would take the store too.
        assert!(is_protected(&home.join(".config")));
    }

    #[test]
    fn token_files_under_home_are_protected() {
        let home = dunce(&dirs::home_dir().unwrap()).unwrap();
        assert!(is_protected(&home.join(".docker").join("config.json")));
        assert!(is_protected(
            &home.join(".config").join("gh").join("hosts.yml")
        ));
        assert!(is_protected(&home.join(".git-credentials")));
        assert!(is_protected(&home.join(".npmrc")));
        assert!(is_protected(&home.join(".netrc")));
    }

    #[test]
    fn system_dirs_are_protected_under_their_canonical_spelling() {
        // What `check` compares is canonical (macOS `/etc` is `/private/etc`, Windows may say
        // `D:\WINDOWS` for `D:\Windows`), so the protected list must match that form too.
        let protection = Protection::new();
        for dir in system_dirs() {
            if let Ok(canon) = dunce(&dir) {
                assert!(
                    protection.is_system(&canon.join("x")),
                    "{}",
                    canon.display()
                );
            }
        }
    }

    #[cfg(windows)]
    #[test]
    fn system_root_spelling_case_does_not_matter() {
        // `%SystemRoot%` may arrive as `C:\WINDOWS` while the canonical form is
        // `C:\Windows` (or the reverse): protection must hold either way.
        let root = std::env::var_os("SystemRoot")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
        let upper = PathBuf::from(root.to_string_lossy().to_uppercase());
        assert!(is_protected(&upper.join("System32").join("drivers")));
    }

    #[test]
    fn drive_root_system_files_are_protected() {
        let root = std::env::temp_dir()
            .ancestors()
            .last()
            .unwrap()
            .to_path_buf();
        for n in [
            "pagefile.sys",
            "hiberfil.sys",
            "System Volume Information",
            "$Recycle.Bin",
        ] {
            assert!(is_protected(&root.join(n)), "{n}");
        }
        // Same names deeper in the tree are ordinary files.
        assert!(!is_protected(&root.join("backup").join("pagefile.sys")));
        // OS-owned folders protect their contents too: the Recycle Bin is not user space.
        assert!(is_protected(
            &root.join("$Recycle.Bin").join("S-1-5-21").join("$R.docx")
        ));
        assert!(is_protected(
            &root.join("System Volume Information").join("tracking.log")
        ));
    }

    /// Windows keeps update, installer and servicing caches inside `%SystemRoot%` and
    /// `%ProgramData%`, which are OS trees: `check` refuses them, so a reviewed cache needs the
    /// narrower rule. Everything else stays refused.
    #[cfg(windows)]
    #[test]
    fn reviewed_caches_inside_os_trees_are_allowed_but_nothing_else_is() {
        let root = PathBuf::from(std::env::var_os("SystemRoot").unwrap());
        let download = root.join("SoftwareDistribution/Download");
        assert!(
            is_protected(&download),
            "an OS tree is not deletable on a raw request"
        );
        if download.is_dir() {
            assert_eq!(
                check(&download, std::slice::from_ref(&root)).unwrap_err(),
                "pasta protegida do sistema"
            );
            assert!(check_reviewed_cache(&download, std::slice::from_ref(&root)).is_ok());
        }

        // A reviewed cache does not unlock the drive-root OS entries.
        let bin = PathBuf::from(format!(
            "{}\\$Recycle.Bin",
            std::env::var("SystemDrive").unwrap()
        ));
        assert_eq!(
            check_reviewed_cache(&bin, &[bin.parent().unwrap().to_path_buf()]).unwrap_err(),
            "pasta protegida do sistema"
        );
        // Nor the user's known folders.
        if let Some(downloads) = dirs::download_dir().and_then(|d| dunce(&d).ok()) {
            assert_eq!(
                check_reviewed_cache(&downloads, &[downloads.parent().unwrap().to_path_buf()])
                    .unwrap_err(),
                "pasta protegida do sistema"
            );
        }
        // Nor a path outside the analysed root.
        assert_eq!(
            check_reviewed_cache(&root, &[root.join("Temp")]).unwrap_err(),
            "fora da área analisada"
        );
    }

    #[cfg(unix)]
    #[test]
    fn only_dangling_links_inside_the_root_can_be_removed() {
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let broken = root.path().join("broken");
        std::os::unix::fs::symlink(root.path().join("gone"), &broken).unwrap();
        assert!(check_dangling_link(&broken, root.path()).is_ok());

        // A working link points at real data: it is not this feature's to remove.
        std::fs::write(root.path().join("real"), "x").unwrap();
        let ok = root.path().join("ok");
        std::os::unix::fs::symlink(root.path().join("real"), &ok).unwrap();
        assert!(check_dangling_link(&ok, root.path()).is_err());

        // Same dangling link, but living outside the searched root.
        let stray = outside.path().join("broken");
        std::os::unix::fs::symlink(outside.path().join("gone"), &stray).unwrap();
        assert!(check_dangling_link(&stray, root.path()).is_err());
    }
}
