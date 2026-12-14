# AGENTS.md

Faxina: Tauri 2 desktop disk cleaner. Rust backend (`src-tauri/`) scans, classifies and deletes; React 19 + Tailwind v4 frontend (`src/`) renders the treemap/rings, the cleaners and the black-hole delete animation. UI copy is pt-BR; code, comments and commits are English.

## Commands

| Task | Command |
|---|---|
| Install | `bun install` |
| Run app | `bun tauri dev` |
| Lint / format | `bun run lint` / `bun run format` (Biome) |
| Types | `bun run typecheck` |
| Frontend tests | `bun run test` (happy-dom is preloaded from `bunfig.toml`) |
| UI e2e | `bun run test:e2e` (Playwright starts Vite; `PW_CHROMIUM=<path>` reuses a local Chromium) |
| Rust gates | `cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` |
| Demo data | `bun scripts/demo-fixture.ts <new-dir>` (refuses existing paths) |
| Release bundle | `bun tauri build` (needs `TAURI_SIGNING_PRIVATE_KEY[_PASSWORD]` because `createUpdaterArtifacts` is on) |

`cargo` needs `../dist` to exist (`tauri::generate_context!` embeds it): run `bun run build` once before `cargo test` on a clean checkout.

CI gates (`.github/workflows/ci.yml`): commitlint (PRs), reusable `validate` (frontend), `e2e` (Playwright, headless Chromium), `cargo fmt --check` + `clippy -D warnings` + `cargo test` on Ubuntu/Windows/macOS, and an informational `bun audit`/`cargo audit` job (`continue-on-error`; open advisories live in `SECURITY.md`). `security.yml` runs the shared security scan; `release.yml` only runs after green CI on `main`.

## Layout

- `src-tauri/src/listing.rs`: directory listing with file ids (Windows: one `FileIdBothDirectoryInfo` call per 64 KB of entries, NTFS only), so hard links count once.
- `lockers.rs`: asks Windows' Restart Manager which programs hold a file open, so a refused removal (trash or permanent) names the one to close; a trash refusal of a folder reports the entry inside that stayed.
- `scan.rs`: parallel walk. `category.rs`: name and extension rules. `view.rs`: pruning, suggestions, biggest files, in-memory removal. `guard.rs`: deletion checks.
- `junk.rs`: cleaning. `preview` is the dry run behind the dialog's "Simular" (same plan as `clean`, removes nothing). `junk_defs.rs`: known caches (globs, file patterns, exclusions) and the rule builders; the Windows list lives in `junk_windows_defs.rs` (OS caches, dev tools) and `junk_windows_apps_defs.rs` (browsers, desktop apps), in that order. `junk_groups.rs`: the review categories and their display order; a definition names exactly one and `JunkScan.groups` carries the order to the frontend. Tests: `every_definition_names_a_known_group`, `every_group_has_at_least_one_definition`.
- `junk_desktop_defs.rs`: cache, log and crash folders of Windows desktop apps, hand-picked from the Winapp2.ini that FluentCleaner ships (CC BY-SA 4.0, attributed in the module and README). Never copy entries wholesale.
- `junk_desktop_extra_defs.rs` (more Windows apps: peripherals, media servers, launchers) and `junk_browsers_defs.rs` (minor Chromium/Gecko browsers, reusing `chromium_caches!`) follow the same Winapp2 rules. `junk_electron_defs.rs`: more Electron apps on every OS through `junk_apps_defs::electron!` (cache, GPU, crash and log folders only).
- `junk_leftovers_defs.rs`: setup and update logs, kernel dumps, Windows Update downloads, `Windows.old`, installer payloads. The big ones are opt-in. Never `Windows\Installer`, `Package Cache` or `WinSxS`.
- `junk_projects.rs`: finds project roots on every volume by manifest (Gradle, Maven, Flutter, Composer, Terraform, .NET, Haskell, Elixir, Zig, plus Node, Rust, Python). Their build folders are opt-in in `junk_optin_defs.rs`. Editor extensions (`.vscode/extensions`), global bun/Yarn/pnpm installs and `.app` bundles are installed software, never projects. `junk_models.rs`: finds model stores on every volume by naming plus layout (`models`, `checkpoints`, `hub`, `huggingface` with Ollama's `blobs`/`manifests`, Hugging Face's `hub/models--*`, or files like `.gguf`/`.safetensors`); never descends into `Users`, personal libraries or OS trees, and the `model-stores` definition is opt-in. `junk_builds.rs`: finds Cargo target directories (`CACHEDIR.TAG` + `.rustc_info.json`, names like `cargo-build-cache`) and package stores (`.pnpm-store`) on every volume; a project's own `target/` stays with the project discovery, and both definitions are opt-in.
- `dupes.rs`: duplicate finder. Skips dot-folders below the root, OS and credential trees, `.DS_Store`, `Thumbs.db`. Drops a file whose size or mtime changed while hashing. `ExcludedNames` skips exact names the user typed, never paths or wildcards.
- `empty.rs`: empty folders and dangling links. Links are removed only via `guard::check_dangling_link`, never through `delete_paths`.
- `worktrees/`: linked git worktrees (`find` walks, `layout` reads `.git` pointers, `state` asks git for the verdict, `remove`, `git` runs the bounded call) with the verdict git itself gives (cleared environment, `core.fsmonitor` off, only `.git` files pointing into `worktrees/`, never submodules, a repository declaring its own `filter.*` refused because `git status` would execute it), reported as an `Allowance`: `synced`, `recoverable` (local work that stays in the trash/repository), `definitive` (exists nowhere else) or `never`.
- `history.rs`: per-root scan snapshots in the app data dir (`history.json`) and the read-only "what grew" comparison. `trend.rs`: every kept snapshot of the scanned root as points plus the growth of each neighbouring pair (`get_trend`, read-only). `downloads.rs`: installers, disk images and archives in Downloads older than N months, from the in-memory scan (`forgotten_downloads`); never pre-selected, removed only through `delete_paths`.
- `background.rs`: launch at login (`tauri-plugin-autostart` with `--background`): the window starts hidden (`visible: false` in `tauri.conf.json`, shown in `setup` for normal launches), a tray icon brings it back and closing hides it. `src/hooks/useRoutineAlerts.ts` + `src/lib/routineAlert.ts` re-run the read-only junk scan when the routine is due and send one system notification per due date; nothing is removed without the user.
- `query.rs`: instant search over the in-memory scan (name substring or `*`/`?` glob, size, kind, untouched-for-N-months; files only when an age is set). Never reads the disk. `export.rs`: CSV, JSON and HTML rendering. CSV cells starting with `=+-@` get a leading `'`; HTML is escaped.
- `cli.rs` and `src/bin/faxina-cli.rs`: read-only CLI (`search`, `scan`, `junk`) that never deletes.
- `commands/`: the only Tauri surface, one file per feature (`scan_cmd`, `insight_cmd`, `delete`, `junk_cmd`, `dupes_cmd`, `empty_cmd`, `worktrees_cmd`, `system`); `AppState` lives in `mod.rs`. `export_report` recomputes the rows from the scan; the webview never sends them.
- UI shell ("Órbita"): `Rail.tsx` switches four spaces; `src/lib/spaces.ts` maps every `Page` (including Buscar, `Search.tsx`) to Agora, Explorar, Limpar and Ajustes, and feeds the Ctrl K `CommandPalette`. `src/lib/grouping.ts` buckets the review by category (`GROUP_ORDER` mirrors `junk_groups.rs` and is only the pre-scan fallback). `src/lib/review.ts` owns the review filters and ordering (search, category, status, size/name/folder); opt-in items are never included in a "select all".
- `Orbit.tsx`: the one tray for map marks and picked cache categories. Its "Engolir" goes through `ConfirmDialog`, then `swallowOrbit` in `App.tsx`, which runs `src/lib/swallow.ts` `runSwallow` (backend commands injected, tested without Tauri). `src/lib/orbit.ts` `planOrbit` routes each item to the command allowed to remove it: map marks, big files, duplicates and empty folders via `delete_paths` (chosen destination); dangling links via `delete_broken_links` and worktrees via `delete_worktrees` carrying the `optIn` the item was picked with (both always trash); caches via `junk_clean` by ID.
- Panels keep their own delete buttons. After a swallow they remount (`epoch`), so no removed row stays listed.
- Palette colors come from overriding Tailwind's slate and amber scales in `styles.css`. Shell styles live in `orbit.css`; avoid class names already in `theme.css` (e.g. `.orbit`, `.app-shell`).
- `src/lib/api.ts`: typed `invoke` wrappers, kept in sync with the `commands/` serde shapes. `test/ipc-mock.ts` stands in for the backend in tests (one fixture for Playwright and component tests); a command it does not answer fails the e2e run, so add new commands there too. `src/components/*`: one component per file. `src/hooks/useHole.ts`: delete animation. `App.tsx` only wires the hooks that own its state: `useNavigation` (page, palette), `useCleanupLog` (settings, history, totals), `useMachine` (home, disks, update check), `useJunkReview` (cache analysis, picks, left-out locations), `useOrbitPicks` (map marks, queued items), `useNotice`.
- Tests: `src/**/*.test.ts(x)` run under `bun test` (component tests render through `test/dom.ts`); `e2e/*.e2e.ts` run under Playwright and assert what reaches the IPC (`delete_paths`, `junk_clean`, `delete_worktrees` and their destination/opt-in), not just what the screen shows.

## Safety invariants (do not weaken)

- `Node.reclaimable` is set only by name rules or inheritance from a matching ancestor. Never derive it from the display `kind` (a folder *colored* Build still holds source code). Test: `dominant_color_does_not_make_a_folder_reclaimable`.
- Every path from the webview goes through `guard::check` against the current scan/duplicate roots before removal. Reviewed junk caches living inside `%SystemRoot%`/`%ProgramData%` (Windows Update downloads, log and installer leftovers) go through `guard::check_reviewed_cache`, which relaxes only the OS-tree rule: links, drive-root OS entries, the user's known folders and paths outside the analysed root stay refused. `C:\Windows\Installer`, `ProgramData\Package Cache` and `WinSxS` are never targets. Test: `reviewed_caches_inside_os_trees_are_allowed_but_nothing_else_is`. `delete_paths` also checks the paths against the duplicate groups last shown (`dupes::refused_selection`): it refuses a request that takes every copy of a group and any file whose size or mtime changed since the search. Test: `a_request_can_never_take_every_copy_of_a_group`.
- A worktree leaves the disk only after git confirms the state and the caller granted exactly that much: `delete_worktrees` takes an `OptIn` (`synced` | `local` | `definitive`, default `synced`), only accepts paths from the list last shown, re-runs the check per path (a local edit after the search is refused, never widened by an earlier opt-in) and removes only the admin dir of that one worktree, always to the OS trash. `synced` needs no confirmation; `local` covers uncommitted files, commits outside the remote, a stash and a repository without a remote, because the files land in the trash and the commits stay in the shared repository (or inside the trashed `.git`); `definitive` is reserved for a detached HEAD whose commits no branch names, submodule history kept in the admin dir and a main checkout with linked worktrees. A lock, a repository-declared `filter.*` and metadata that does not belong to the expected repository are `never`: no opt-in passes them. The git call has a deadline and a cleared `GIT_*` environment (machine config stays in play so filters like `filter.lfs` behave as usual), and the admin dir must canonically sit under the repository's common dir. Test: `a_removal_is_bound_to_the_worktrees_last_shown`, `removal_refuses_changes_made_after_the_search_then_cleans_the_git_metadata`, `each_reason_to_hold_a_checkout_back_gets_its_own_opt_in`.
- Junk cleaning takes IDs, never paths; locations come only from `junk_defs.rs`. The review may leave single locations out: `junk_clean`/`junk_preview` take `skip` `(id, path)` pairs that only filter the reviewed snapshot and can never add a path. Test: `a_skipped_location_is_left_alone_and_unknown_paths_add_nothing`. Never list cookies, logins, history or profile data (a test scans for those words). The trash/permanent choice picked in the dialog travels down to `junk::clean` — never assume one of them.
- Anything user-chosen or costly to get back (model stores, emulators, backups, Docker disks) lives in `junk_optin_defs.rs` through `opt_in(..)`: the UI leaves it unticked with the warning. Chat transcripts, cloud credential caches and profile data stay out entirely. Model weights (Hugging Face, Ollama, Unsloth, LiteRT-LM, Coqui TTS, discovered stores) are always opt-in; `junk_models` only offers folders whose layout says "downloaded weights", and locally trained checkpoints get the caution that they have no other copy.
- Generic names (`cache`, `tmp`, `temp`) are Cache only under app data (`DirHints::under_app_data`); anywhere else they may be user work.
- Drive-root OS entries (`pagefile.sys`, `hiberfil.sys`, `System Volume Information`, …) are protected in `guard.rs` and filtered out of suggestions and of the biggest-files list.
- `JunkDef.procs` names programs that keep a cache open (browsers on Windows). `junk::clean` refuses those targets while the process runs and `JunkItem.running` lets the UI say which one to close. Test: `a_running_program_blocks_its_definition_only`.
- Default delete target is the OS trash; permanent delete is an explicit opt-in. Every `Swallow` action reports `trashed` (the part of `freed` in the trash) so the black hole never calls trashed bytes "liberados" (`src/lib/holeLabel.ts`).
- The hard-link set belongs to one scan (`Links` is created inside `scan()`); keeping it on the long-lived `Progress` made every later scan report an empty tree. Test: `rescanning_with_the_same_progress_is_stable`.

## Release flow

Conventional Commits on `main` → CI green → `release.yml` runs semantic-release (bumps `package.json`, writes `CHANGELOG.md`, tags `vX.Y.Z`, creates a draft) → tauri-action builds and signs every platform into that draft (with `uploadUpdaterJson: false`) → `scripts/updater-manifest.ts` writes one `latest.json` from the signed assets (parallel jobs used to overwrite each other's entries) → the draft is published, which moves `releases/latest/download/latest.json` for the updater. Windows signing (Azure Artifact Signing) and the `winget` job switch on only when their repository variables exist; see `docs/release-signing.md`. The app version comes from `package.json` (`tauri.conf.json` → `"version": "../package.json"`); `Cargo.toml`'s version is not used. Never hand-edit `CHANGELOG.md` or the version.

## Gotchas

- Windows with "Animation effects" off reports `prefers-reduced-motion: reduce`; the black hole then runs its short form unless the user picks "Animações: sempre".
- `window.__TAURI_INTERNALS__` is frozen; to drive the dev app over CDP (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333`), call React props through the fiber instead of patching `invoke`. From Git Bash, pass Windows paths with `/` — MSYS rewrites backslashes in arguments.
- Duplicate hashing of multi-GB files has no intra-file progress; the counter moves per file.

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