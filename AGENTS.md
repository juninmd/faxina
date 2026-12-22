# AGENTS.md

Faxina: Tauri 2 desktop disk cleaner. Rust backend (`src-tauri/`) scans, classifies and deletes; React 19 + Tailwind v4 frontend (`src/`) renders the treemap/rings, the cleaners and the black-hole delete animation. UI copy is pt-BR; code, comments and commits are English.

Read "How it fits together", find your screen in "Feature map", then open only those files. Most Rust modules start with a `//!` header that holds the detail left out here.

## Commands

| Task | Command |
|---|---|
| Install | `bun install` |
| Run app | `bun tauri dev` |
| Lint / format | `bun run lint` / `bun run format` (Biome) |
| Types | `bun run typecheck` |
| Frontend tests | `bun run test`; one file: `bun test src/lib/orbit.test.ts` |
| UI e2e | `bun run test:e2e` (Playwright starts Vite; `PW_CHROMIUM=<path>` reuses a local Chromium) |
| Rust gates | `cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test`; one test: `cargo test <name>` |
| Demo data | `bun scripts/demo-fixture.ts <new-dir>` (refuses existing paths) |
| Release bundle | `bun tauri build` (needs `TAURI_SIGNING_PRIVATE_KEY[_PASSWORD]` because `createUpdaterArtifacts` is on) |

`cargo` needs `../dist` to exist (`tauri::generate_context!` embeds it): run `bun run build` once before `cargo test` on a clean checkout.

## How it fits together

```
component / hook → src/lib/api.ts → commands/*.rs → feature module → guard.rs → remove.rs
                   (typed invoke)   (AppState)      (scan, junk…)    (checks)   (trash or permanent)
```

- **State.** `AppState` (`commands/mod.rs`) keeps the last scan tree and what each search last showed. Removals are checked against that, never against what the webview claims. Searches carry an epoch or ticket: only the newest one may publish its result.
- **Scan once, read many.** `scan.rs` builds one `Node` tree (`model.rs`). Map, suggestions, biggest files, search, downloads, growth and export read it in memory through `from_scan`; they never go back to the disk.
- **Two ways to delete.** Panels have their own delete button and send files only to the trash. The Órbita tray collects marks, panel items and caches and runs them together:
  `Orbit.tsx` → `ConfirmDialog` → `swallowOrbit` (`App.tsx`) → `planOrbit` (`lib/orbit.ts`) → `runSwallow` (`lib/swallow.ts`, commands injected, tested without Tauri).
- **Each item has one command allowed to remove it:**

| Item | Command | Destination |
|---|---|---|
| map marks, big files, search hits, downloads, duplicates, empty folders | `delete_paths` | the one chosen in the dialog (panel buttons: always the trash) |
| dangling links | `delete_broken_links` | the link itself is removed, not trashed |
| worktrees | `delete_worktrees` with the `optIn` the item was picked with | always the trash |
| caches | `junk_clean`, by ID | the one chosen in the dialog |

- **After a swallow** panels remount (`epoch` in `App.tsx`), so no removed row stays listed. The backend also takes removed items off the scan tree: `ScanData::forget` for paths and worktrees, `view::resync` for what a cache cleanup left behind.
- **Progress events:** `scan-progress`, `junk-progress`, `dupes-progress`, `worktrees-progress`.
- **`App.tsx` only wires** the hooks that own its state: `useScan` (tree, view), `useNavigation` (page, palette), `useCleanupLog` (settings, history, totals), `useMachine` (home, disks, update check), `useJunkReview` (cache analysis, picks, left-out locations), `useOrbitPicks` (map marks, queued items), `useHole` (delete animation), `useNotice` (the message `Toast.tsx` shows, with an `ok`/`error` tone; it waits while the hole is on screen).

## Feature map

Paths: components in `src/components/`, commands in `src-tauri/src/commands/`, Rust in `src-tauri/src/`. Four spaces (`Rail.tsx`) hold every `Page`; `src/lib/spaces.ts` is the source for tabs and the Ctrl K `CommandPalette`.

| Space · tab (`Page`) | Component | Command file | Rust |
|---|---|---|---|
| Agora (`overview`) | `Overview`, `RecycleBinCard` | `system`, `scan_cmd` | `recycle_bin`, `history`, `disks` |
| Explorar · Mapa (`map`) | `DiskMap` → `MapView` → `Treemap` / `Sunburst`, `Sidebar` | `scan_cmd` | `scan`, `view` |
| Explorar · Grandes (`bigfiles`) | `BigFiles`, `ForgottenDownloads` | `scan_cmd`, `insight_cmd` | `view`, `downloads` |
| Explorar · Buscar (`search`) | `Search` | `scan_cmd` | `query`, `export` |
| Explorar · Cresceu (`growth`) | `Growth`, `TrendChart` | `scan_cmd`, `insight_cmd` | `history`, `trend` |
| Limpar · Caches (`review`) | `Review`, `VirtualDisksCard`, `RecycleBinCard` | `junk_cmd`, `vdisk_cmd`, `system` | `junk*`, `vdisk`, `recycle_bin` |
| Limpar · Duplicatas (`dupes`) | `DupesPanel` | `dupes_cmd` | `dupes` |
| Limpar · Vazios e links (`empty`) | `EmptyPanel` | `empty_cmd` | `empty` |
| Limpar · Repositórios (`worktrees`) | `WorktreesPanel` | `worktrees_cmd` | `worktrees/` |
| Ajustes (`coverage`, `routine`, `report`, `updates`) | `Coverage`, `Routine`, `ReportPanel`, `Updates` | none (local storage, updater plugin) | `background` |
| Removal and undo | `Orbit`, `ConfirmDialog`, `BlackHole` | `delete`, `undo_cmd` | `guard`, `remove`, `undo` |

### Recipes

- **New command:** function in `commands/<feature>.rs` → register it in `lib.rs` (`generate_handler!`) → wrapper and types in `src/lib/api.ts` (match the serde shape) → answer in `test/ipc-mock.ts` (an unmocked command fails e2e). Only plugin APIs need `capabilities/default.json`.
- **New page:** `Page` in `src/domain.ts` → `SPACES` in `spaces.ts` → `lazyPage` and render in `App.tsx`.
- **New cache:** pick the `junk_*_defs.rs` below → `def(..)`/`caches(..)` with one group of `junk_groups.rs`; `opt_in(..)` if it is costly to get back, `needs_closed(..)` if a running program holds it. The frontend shows unknown IDs by itself; `BASE_RULES` (`domain.ts`) only adds pre-scan rows and nicer copy, and its `AppData` rows show only on Windows unless the scan found them.
- **New setting:** `Settings`, `DEFAULT_SETTINGS` and `readSettings` in `src/domain.ts` → `Routine.tsx`.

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

## Frontend (`src/`)

Reuse before writing a new one:

| Need | Use |
|---|---|
| Ticks with Shift range | `usePicks` (`lib/picks.ts`); a range only covers rows on screen that can be picked |
| Picks of a file list, Órbita and trash | `useFilePicks`; `trashPaths` for the call alone |
| List parts | `FileRow`, `PickBox`, `PickActions`, `RangeHint`, `ShowMore`, `FilterChip`, `FolderPicker` |
| Page heading, empty and error states | `PageHeading`, `EmptyState`, `ErrorAlert` |
| Button, select and toolbar classes | `components/controls.ts` |
| Dialogs, copy, canvas loop | `useModalDialog`, `useCopy`, `lib/canvasLoop.ts` |
| Sizes, counts, plurals | `lib/format.ts` |

- One component per file. Duplicatas keeps its own toggle, because one copy of each group must stay.
- `src/domain.ts`: pages, cache rules, settings, reports and what goes to local storage. `lib/review.ts`: review filters and ordering; opt-in items are never included in a "select all".
- Alerts: `useRoutineAlerts` + `lib/routineAlert.ts` re-run the read-only junk scan when the routine is due and send one notification per due date. `useLowDiskAlerts` + `lib/lowDisk.ts` notify once per crossing below `Settings.lowDisk` percent free (read-only and tiny mounts skipped, re-armed past the limit plus a margin). Nothing is removed without the user.
- Styles: palette colors come from overriding Tailwind's slate and amber scales in `styles.css`; shell styles live in `orbit.css`, resets and the map screen in `theme.css`. Do not reuse a class name across them.

## Tests

- `src/**/*.test.ts(x)` and `scripts/*.test.ts` run under `bun test`; component tests render through `test/dom.ts` (happy-dom is preloaded from `bunfig.toml`). Spy on `api` and restore it; `mock.module` leaks into other files.
- `e2e/*.e2e.ts` run under Playwright and assert what reaches the IPC (`delete_paths`, `junk_clean`, `delete_worktrees` and their destination/opt-in), not just what the screen shows.
- `test/ipc-mock.ts` is the one backend stand-in for both.
- Rust tests live in each module; the tests named below guard the invariants.

## Safety invariants (do not weaken)

**Paths**
- Every path from the webview goes through `guard::check` against the current scan, duplicate and empty-folder roots before removal (worktrees: the root last searched). Reviewed junk caches inside `%SystemRoot%`/`%ProgramData%` (Windows Update downloads, log and installer leftovers) go through `guard::check_reviewed_cache`, which relaxes only the OS-tree rule: links, drive-root OS entries, the user's known folders and paths outside the analysed root stay refused. Test: `reviewed_caches_inside_os_trees_are_allowed_but_nothing_else_is`.
- `C:\Windows\Installer`, `ProgramData\Package Cache` and `WinSxS` are never targets.
- Drive-root OS entries (`pagefile.sys`, `hiberfil.sys`, `System Volume Information`, …) are protected in `guard.rs` and filtered out of suggestions and of the biggest-files list.
- `delete_paths` also checks the duplicate groups last shown (`dupes::refused_selection`): it refuses a request that takes every copy of a group and any file whose size or mtime changed since the search. Test: `a_request_can_never_take_every_copy_of_a_group`.

**Classification**
- `Node.reclaimable` is set only by name rules or inheritance from a matching ancestor. Never derive it from the display `kind` (a folder *colored* Build still holds source code). Test: `dominant_color_does_not_make_a_folder_reclaimable`.
- Generic names (`cache`, `tmp`, `temp`) are Cache only under app data (`DirHints::under_app_data`); anywhere else they may be user work.
- The hard-link set belongs to one scan (`Links` is created inside `scan()`); keeping it on the long-lived `Progress` made every later scan report an empty tree. Test: `rescanning_with_the_same_progress_is_stable`.

**Caches**
- Cleaning takes IDs, never paths; locations come only from the `junk_*_defs.rs` definitions. `junk_clean`/`junk_preview` take `skip` `(id, path)` pairs that only filter the reviewed snapshot and can never add a path. Test: `a_skipped_location_is_left_alone_and_unknown_paths_add_nothing`.
- Never list cookies, logins, history or profile data (a test scans for those words). Chat transcripts and cloud credential caches stay out entirely.
- Anything user-chosen or costly to get back (model stores, emulators, backups, Docker disks) goes through `opt_in(..)`: the UI leaves it unticked with the warning. Model weights (Hugging Face, Ollama, Unsloth, LiteRT-LM, Coqui TTS, discovered stores) are always opt-in; `junk_models` only offers folders whose layout says "downloaded weights", and locally trained checkpoints get the caution that they have no other copy.
- `JunkDef.procs` names programs that keep a cache open. `junk::clean` refuses those targets while the process runs and `JunkItem.running` lets the UI say which one to close. Test: `a_running_program_blocks_its_definition_only`.

**Destination**
- The default is the OS trash; permanent delete is an explicit opt-in. The choice picked in the dialog travels down to `junk::clean`; never assume one of them.
- Every `Swallow` action reports `trashed` (the part of `freed` in the trash) so the black hole never calls trashed bytes "liberados" (`src/lib/holeLabel.ts`).

**Worktrees**
- A worktree leaves the disk only after git confirms the state and the caller granted exactly that much. `delete_worktrees` takes an `OptIn` (default `synced`), only accepts paths from the list last shown, re-runs the check per path (a local edit after the search is refused, never widened by an earlier opt-in) and removes only the admin dir of that one worktree, always to the OS trash.

| `Allowance` → `OptIn` | Covers |
|---|---|
| `synced` → `synced` | git confirms everything is on the remote; no confirmation needed |
| `recoverable` → `local` | uncommitted files, commits outside the remote, a stash, a repository without a remote: files land in the trash, commits stay in the shared repository (or inside the trashed `.git`) |
| `definitive` → `definitive` | detached HEAD whose commits no branch names, submodule history kept in the admin dir, a main checkout with linked worktrees |
| `never` → none | a lock, a repository-declared `filter.*`, metadata that does not belong to the expected repository |

- Only `.git` files pointing into `worktrees/` count as linked worktrees, never submodules. A repository declaring its own `filter.*` is refused because `git status` would execute it.
- The git call has a deadline, `core.fsmonitor` off and a cleared `GIT_*` environment (machine config stays in play so filters like `filter.lfs` behave as usual), and the admin dir must canonically sit under the repository's common dir.
- Tests: `a_removal_is_bound_to_the_worktrees_last_shown`, `removal_refuses_changes_made_after_the_search_then_cleans_the_git_metadata`, `each_reason_to_hold_a_checkout_back_gets_its_own_opt_in`.

## CI and release

- `ci.yml` gates: commitlint (PRs), reusable `validate` (frontend), `e2e` (Playwright, headless Chromium), and `cargo fmt --check` + `clippy -D warnings` + `cargo test` on Ubuntu/Windows/macOS, plus `bun tauri build --debug --no-bundle` on Ubuntu (catches npm/crate Tauri mismatches before a release does). The `bun audit`/`cargo audit` job is informational (`continue-on-error`; open advisories live in `SECURITY.md`). `security.yml` and `sast.yml` run the shared scans on `main`; `comments-scan.yml` scans issue and PR comments.
- Release: Conventional Commits on `main` → CI green → `release.yml` runs semantic-release (bumps `package.json`, writes `CHANGELOG.md`, tags `vX.Y.Z`, creates a draft) → tauri-action builds and signs every platform into that draft (`uploadUpdaterJson: false`) → `scripts/updater-manifest.ts` writes one `latest.json` from the signed assets (parallel jobs used to overwrite each other's entries) → the draft is published, which moves `releases/latest/download/latest.json` for the updater. The run fails if that file does not name the version it just published.
- Windows signing (Azure Artifact Signing) and the `winget` job switch on only when their repository variables exist; see `docs/release-signing.md`.
- The app version comes from `package.json` (`tauri.conf.json` → `"version": "../package.json"`); `Cargo.toml`'s version is not used. Never hand-edit `CHANGELOG.md` or the version.

## Gotchas

- No view transitions on Linux (`useNavigation.ts`): WebKitGTK crashes the whole app inside one on some graphics setups.
- Windows with "Animation effects" off reports `prefers-reduced-motion: reduce`; the black hole then runs its short form unless the user picks "Animações: sempre".
- `window.__TAURI_INTERNALS__` is frozen; to drive the dev app over CDP (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`), call React props through the fiber instead of patching `invoke`. From Git Bash, pass Windows paths with `/` — MSYS rewrites backslashes in arguments.
- Duplicate hashing reads files above `CHUNK` (64 MiB) in chunks so `DupTick.bytes` moves inside a big file; tests shrink `CHUNK` to 1 MiB.

<!-- base-actions-main-policy -->
## GitHub Actions — padrão obrigatório (@main)

- Referencie as actions internas sempre pelo branch, nunca por SHA:
  - `uses: juninmd/base-actions/<action>@main`
  - `uses: juninmd/base-actions/.github/workflows/<arquivo>.yml@main`
- Não fixe `@<sha>` em `juninmd/base-actions`: a atualização é centralizada no
  `main` e passa a valer no próximo run.
- PRs cujos checks não iniciam por billing/spending limit são mesclados pelo bot central
  `juninmd/base-actions/.github/workflows/auto-merge-billing-blocked.yml`.
  Para impedir o merge automático de um PR, aplique a label `do-not-merge`.