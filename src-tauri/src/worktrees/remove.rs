//! Removal of one checkout, always to the trash and only as far as the opt-in reaches.

use std::path::Path;

use super::layout::{admin_under_common, common_dir, linked_worktree_admin, main_git_dir};
use super::state::{read_state, Block};
use super::{permitted, OptIn, Outcome};

/// Removes one worktree the user allowed this much (`opt_in`), taking the checkout and its git
/// metadata to the same destination so a restore from the Recycle Bin keeps the pair usable. A
/// forced removal is still a trash move: the files sit in the Recycle Bin and, for a checkout on a
/// branch, the commits stay in the shared repository. This screen has no permanent-delete option.
pub fn remove(path: &Path, opt_in: OptIn) -> Result<Outcome, String> {
    let Some(admin) = linked_worktree_admin(path) else {
        return remove_repository(path, opt_in);
    };
    if admin.join("locked").exists() {
        return Err("worktree travada: rode `git worktree unlock` antes".into());
    }
    let common =
        common_dir(path).ok_or("não foi possível localizar o repositório desta worktree")?;
    if !admin_under_common(&admin, &common) {
        return Err("os metadados desta worktree não estão no repositório esperado".into());
    }
    // Re-checked here, not only at search time: a commit or a local edit may have appeared since,
    // and the opt-in only travels as far as the user actually granted.
    let state = read_state(path, Some(&admin));
    permitted(
        state.allowance(),
        opt_in,
        state.block.as_ref().map(Block::text),
    )?;
    let (size, _) = crate::junk::dir_size(path);
    let targets = [path.to_path_buf()];
    let removal = crate::remove::remove_all(&targets, false)
        .pop()
        .ok_or("nada para remover")?;
    removal.result?;

    // The checkout is gone, so git can no longer describe the admin dir; the path was validated
    // above and is checked once more (cheaply) before it moves.
    let mut warnings = Vec::new();
    if !admin_under_common(&admin, &common) {
        warnings.push(format!(
            "checkout removido, mas os metadados do git ficaram em {}; rode `git worktree prune`",
            admin.display()
        ));
        return Ok(Outcome {
            freed: size,
            warnings,
        });
    }
    let admin_targets = [admin.clone()];
    let admin_removal = crate::remove::remove_all(&admin_targets, false)
        .pop()
        .ok_or("nada para remover")?;
    if let Err(error) = admin_removal.result {
        warnings.push(format!(
            "checkout removido, mas os metadados do git ficaram em {} ({error}); rode `git worktree prune`",
            admin.display()
        ));
    }
    Ok(Outcome {
        freed: size,
        warnings,
    })
}

/// Removes a main checkout (its `.git` included) to the trash once the user allowed what git
/// reports, again, would be lost. The whole folder moves together, so branches, tags and the stash
/// come back with a restore of the Recycle Bin.
fn remove_repository(path: &Path, opt_in: OptIn) -> Result<Outcome, String> {
    main_git_dir(path).ok_or("não é mais um checkout Git")?;
    let state = read_state(path, None);
    permitted(
        state.allowance(),
        opt_in,
        state.block.as_ref().map(Block::text),
    )?;
    let (size, _) = crate::junk::dir_size(path);
    let targets = [path.to_path_buf()];
    crate::remove::remove_all(&targets, false)
        .pop()
        .ok_or("nada para remover")?
        .result?;
    Ok(Outcome {
        freed: size,
        warnings: Vec::new(),
    })
}
