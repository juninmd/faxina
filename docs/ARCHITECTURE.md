# Faxina por dentro

Module by module, what each part does and why. [AGENTS.md](../AGENTS.md) has the commands, the
feature map and the safety invariants a change must not break; open the section here for the part
you are about to touch.

## Backend (`src-tauri/src/`)

**Scan and reads**
- `listing.rs`: directory listing with file ids (Windows: one `FileIdBothDirectoryInfo` call per 64 KB of entries, NTFS only), so hard links count once. `scan.rs`: parallel walk. `scan_gate.rs`: one scan at a time. `category.rs`: name and extension rules.
- `tree.rs`: the one walk over the scanned tree (search, biggest files, downloads, suggestions). It builds a path only for the nodes that ask for it, so filter by size or name before calling `Trail::path`.
- `view.rs`: pruning, suggestions, stale dependencies, biggest files, in-memory removal.
- `query.rs`: name substring or `*`/`?` glob, size, kind, untouched for N months (files only when an age is set). `export.rs`: CSV, JSON, HTML; CSV cells starting with `=+-@` get a leading `'`, HTML is escaped. `export_report` recomputes the rows from the scan; the webview never sends them.
- `history.rs`: per-root snapshots in the app data dir (`history.json`) and "what grew". `trend.rs`: every kept snapshot as points plus the growth between neighbours. `downloads.rs`: installers, disk images and archives in Downloads older than N months; never pre-selected.
- `cli.rs`, `bin/faxina-cli.rs`: CLI (`search`, `scan`, `junk`) that never deletes.

**Removal**
- `guard.rs`: deletion checks. `remove.rs`: trash batch or parallel permanent delete. `lockers.rs`: asks Windows' Restart Manager which programs hold a file open, so a refused removal names the one to close; a trash refusal of a folder reports the entry inside that stayed.
- `undo.rs`: `restore_last` takes no paths and puts back what the last `delete_paths` to the trash removed (`AppState.last_trashed`, top-level targets), matched by original path and deletion time so an older namesake stays in the trash. Consumes the batch. Windows/Linux only (macOS answers "Colocar de Volta"). Links, worktrees and caches have no undo.
- `recycle_bin.rs`: trash size and emptying per OS; refuses when items/bytes differ from what the user confirmed, and Linux/macOS purge only the entries measured.

**Searches**
- Duplicates and empty folders never enter what `Protection::is_program_owned` names below the root: dot-folders, application data, OS and credential trees. The root itself may be the home folder: `deletion_root` refuses only OS and credential trees, and `guard::check` still refuses the known folders as targets.
- `dupes.rs`: also skips `.DS_Store` and `Thumbs.db`; drops a file whose size or mtime changed while hashing. `ExcludedNames` skips exact names the user typed, never paths or wildcards.
- `empty.rs`: empty folders and dangling links. Links leave only via `guard::check_dangling_link`, never through `delete_paths`.
- `worktrees/`: `find` walks, `layout` reads `.git` pointers, `state` asks git for the verdict, `remove`, `git` runs the bounded call. The verdict is an `Allowance`: `synced`, `recoverable`, `definitive` or `never` (see the invariants).

**Caches (`junk*`)**
- `junk.rs`: scan, `clean`, and `preview`, the dry run behind "Simular" (same plan, removes nothing). `junk_groups.rs`: the categories and their order, sent to the frontend as `JunkScan.groups`; `GROUP_ORDER` in `src/lib/grouping.ts` mirrors it as the pre-scan fallback. Tests: `every_definition_names_a_known_group`, `every_group_has_at_least_one_definition`.
- `junk_defs.rs` holds the rule builders and the common list, and assembles the others:

| File | Holds |
|---|---|
| `junk_windows_defs.rs`, then `junk_windows_apps_defs.rs` | Windows OS caches and dev tools; browsers and desktop apps |
| `junk_desktop_defs.rs`, `junk_desktop_extra_defs.rs`, `junk_browsers_defs.rs` | more Windows apps; peripherals, media servers, launchers; minor browsers (`chromium_caches!`) |
| `junk_apps_defs.rs`, `junk_electron_defs.rs` | Electron apps on every OS through `electron!`: cache, GPU, crash and log folders only |
| `junk_tools_defs.rs`, `junk_native_defs.rs`, `junk_ai_defs.rs` | package managers and toolchains; native, mobile, JVM, infra, games; AI tooling |
| `junk_leftovers_defs.rs` | setup and update logs, kernel dumps, Windows Update downloads, `Windows.old`, installer payloads; the big ones are opt-in |
| `junk_optin_defs.rs` | most opt-in entries: project build folders, model stores, emulators, backups, Docker disks (AI tools and leftovers keep their own in their files) |

- The desktop and browser lists are hand-picked from Winapp2.ini (CC BY-SA 4.0, attributed in the modules and README). Never copy entries wholesale.
- Discovery on every volume, all opt-in except the regenerable Node/Python caches of a project:
  - `junk_projects.rs`: project roots by manifest. Editor extensions (`.vscode/extensions`), global bun/Yarn/pnpm installs and `.app` bundles are installed software, never projects.
  - `junk_models.rs`: model stores by name plus layout (Ollama, Hugging Face, `.gguf`/`.safetensors`). Never descends into `Users`, personal libraries or OS trees.
  - `junk_builds.rs`: Cargo target directories (`CACHEDIR.TAG` + `.rustc_info.json`) and package stores (`.pnpm-store`). A project's own `target/` stays with the project discovery.
  - `junk_volumes.rs`: the shallow walk the last two share; each one only says which folder it claims.

**System**
- `background.rs`: launch at login (`--background`): the window starts hidden (`visible: false` in `tauri.conf.json`, shown in `setup` for normal launches), a tray icon brings it back and closing hides it. `disks.rs`: mounted volumes; its two commands are the only ones outside `commands/`.
- `vdisk.rs`: WSL/Docker `.vhdx` in their known `%LOCALAPPDATA%` folders. `compact_vdisk` only takes a path from the list last shown, refuses while Docker Desktop runs, runs `wsl --shutdown` then an elevated `diskpart compact vdisk` (read-only attach). Never deletes.
- `commands/`: one file per feature. Shared entry checks in `mod.rs`: `existing_dir`, `deletion_root`, and `from_scan`, which hands every scan reader the OS-owned filter.

## CI and release

- `ci.yml` gates: commitlint (PRs), reusable `validate` (frontend), `e2e` (Playwright, headless Chromium), and `cargo fmt --check` + `clippy -D warnings` + `cargo test` on Ubuntu/Windows/macOS, plus `bun tauri build --debug --no-bundle` on Ubuntu (catches npm/crate Tauri mismatches before a release does). The `bun audit`/`cargo audit` job is informational (`continue-on-error`; open advisories live in `SECURITY.md`). `security.yml` and `sast.yml` run the shared scans on `main`; `comments-scan.yml` scans issue and PR comments.
- Release: Conventional Commits on `main` → CI green → `release.yml` runs semantic-release (bumps `package.json`, writes `CHANGELOG.md`, tags `vX.Y.Z`, creates a draft) → tauri-action builds and signs every platform into that draft (`uploadUpdaterJson: false`) → `scripts/updater-manifest.ts` writes one `latest.json` from the signed assets (parallel jobs used to overwrite each other's entries) → the draft is published, which moves `releases/latest/download/latest.json` for the updater. The run fails if that file does not name the version it just published.
- Windows signing (Azure Artifact Signing) and the `winget` job switch on only when their repository variables exist; see `docs/release-signing.md`.
- The app version comes from `package.json` (`tauri.conf.json` → `"version": "../package.json"`); `Cargo.toml`'s version is not used. Never hand-edit `CHANGELOG.md` or the version.
