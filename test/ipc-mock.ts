/**
 * A stand-in for the Tauri IPC bridge (`window.__TAURI_INTERNALS__`), so the React UI runs in a
 * plain browser (Playwright) or in happy-dom (component tests) with no Rust backend.
 *
 * The function must stay self-contained: Playwright serializes it into the page, so it cannot
 * close over imports or module-level values. Every call is recorded in `window.__IPC__.calls`.
 */
import type { ViewNode } from "../src/lib/api";

export interface IpcMockOptions {
  /** What the native confirm dialog answers: the OK button or Cancel. */
  dialog?: "ok" | "cancel";
  /** Paths that `delete_paths` refuses, as a locked file would. */
  failPaths?: string[];
  /** Home folder and scanned tree to use instead of the small ones below. */
  home?: string;
  tree?: ViewNode;
  /** Fixed answers by command name; they replace the ones below. */
  answers?: Record<string, unknown>;
}

export interface IpcCall {
  cmd: string;
  args: Record<string, unknown>;
}

export interface IpcRecorder {
  calls: IpcCall[];
  dialogs: string[];
  unmocked: string[];
}

export function installIpcMock(options: IpcMockOptions = {}): void {
  const DAY = 86_400;
  const now = 1_765_000_000;
  const home = options.home ?? "/home/demo";
  const file = (name: string, path: string, size: number, kind: ViewNode["kind"], reclaimable = false): ViewNode => ({
    name,
    path,
    size,
    files: 1,
    modified: now - 90 * DAY,
    kind,
    isDir: false,
    grouped: false,
    reclaimable,
    children: [],
  });
  const dir = (
    name: string,
    path: string,
    kind: ViewNode["kind"],
    children: ViewNode[],
    reclaimable = false,
  ): ViewNode => ({
    ...file(
      name,
      path,
      children.reduce((s, c) => s + c.size, 0),
      kind,
      reclaimable,
    ),
    files: children.length,
    isDir: true,
    modified: now,
    children,
  });
  const smallTree = dir("demo", home, "other", [
    dir("videos", `${home}/videos`, "media", [file("ferias.mp4", `${home}/videos/ferias.mp4`, 2.1e9, "media")]),
    dir("isos", `${home}/isos`, "archives", [file("linux.iso", `${home}/isos/linux.iso`, 4.7e9, "archives")]),
    dir(
      "node_modules",
      `${home}/app/node_modules`,
      "build",
      [file("pkg.js", `${home}/app/node_modules/pkg.js`, 1.4e9, "build", true)],
      true,
    ),
  ]);
  const tree = options.tree ?? smallTree;
  const find = (node: ViewNode, path: string): ViewNode | undefined =>
    node.path === path ? node : node.children.map((c) => find(c, path)).find(Boolean);

  const junk = {
    scanId: 7,
    groups: ["Navegadores", "Desenvolvimento", "Sistema"],
    items: [
      {
        id: "npm",
        label: "Cache do npm",
        group: "Desenvolvimento",
        size: 2.1e9,
        files: 40_000,
        paths: [`${home}/.npm`],
      },
      { id: "tmp", label: "Arquivos temporários", group: "Sistema", size: 3e8, files: 1_200, paths: ["/tmp"] },
      {
        id: "hf",
        label: "Modelos Hugging Face",
        group: "Desenvolvimento",
        size: 1.4e10,
        files: 20,
        paths: [`${home}/.cache/huggingface`],
        caution: "Modelos baixados: o próximo uso baixa de novo.",
      },
    ],
  };
  const dupes = {
    cancelled: false,
    truncated: false,
    groups: [
      {
        hash: "aa",
        size: 5e8,
        files: [
          { path: `${home}/fotos/a.jpg`, modified: now - 3 * DAY },
          { path: `${home}/backup/a.jpg`, modified: now - 2 * DAY },
          { path: `${home}/old/a.jpg`, modified: now - DAY },
        ],
      },
      {
        hash: "bb",
        size: 2e7,
        files: [
          { path: `${home}/x/b.pdf`, modified: now - 5 * DAY },
          { path: `${home}/y/b.pdf`, modified: now - DAY },
        ],
      },
    ],
  };
  const worktree = (path: string, allowance: string, reason: string | null, extra: Record<string, unknown> = {}) => ({
    path,
    kind: "worktree",
    branch: "feat/x",
    head: "abc1234",
    modified: now - 10 * DAY,
    size: 3e8,
    files: 900,
    ignored: 0,
    allowance,
    reason,
    ahead: 0,
    changes: 0,
    ...extra,
  });
  const failing = new Set(options.failPaths ?? []);
  // What the last `delete_paths` sent to the trash, which `restore_last` puts back once.
  let lastTrashed: string[] = [];
  const deleteReport = (paths: string[], permanent: boolean) => {
    const deleted = paths.filter((p) => !failing.has(p));
    if (!permanent && deleted.length) lastTrashed = deleted;
    return {
      freed: deleted.length * 1e8,
      deleted,
      failed: paths.filter((p) => failing.has(p)).map((path) => ({ path, error: "Em uso por Word" })),
    };
  };

  const bigFiles = ["filme.mkv", "backup.zip", "maquina.vdi", "curso.mp4", "fotos.tar"].map((name, i) => ({
    path: `${home}/Arquivos/${name}`,
    name,
    size: 5e9 - i * 6e8,
    modified: now - (i + 1) * 40 * DAY,
    kind: ["media", "archives", "other", "media", "archives"][i],
  }));

  type Args = Record<string, unknown>;
  const handlers: Record<string, (a: Args) => unknown> = {
    home_dir: () => home,
    list_disks: () => [{ mount: "/", total: 512e9, free: 83e9, readOnly: false }],
    disk_info: () => ({ mount: "/", total: 512e9, free: 83e9, readOnly: false }),
    recycle_bin_info: () => ({ bytes: 3.2e9, items: 412 }),
    empty_recycle_bin: () => ({ bytes: 0, items: 0 }),
    start_scan: (a) => find(tree, String(a.path)) ?? tree,
    get_view: (a) => find(tree, String(a.path)) ?? tree,
    cancel_scan: () => null,
    get_suggestions: () => [],
    get_stale_deps: () => [],
    get_growth: () => null,
    get_trend: () => ({
      root: home,
      points: [
        { takenAt: now - 60 * DAY, total: 160e9 },
        { takenAt: now - 30 * DAY, total: 166e9 },
        { takenAt: now, total: 171e9 },
      ],
      steps: [
        { delta: 6e9, grown: [{ path: `${home}/videos`, before: 1e9, beforeKnown: true, after: 5e9, growth: 4e9 }] },
        { delta: 5e9, grown: [{ path: `${home}/videos`, before: 5e9, beforeKnown: true, after: 8e9, growth: 3e9 }] },
      ],
      steady: [`${home}/videos`],
    }),
    forgotten_downloads: (a) =>
      [
        {
          path: `${home}/Downloads/setup-editor.exe`,
          name: "setup-editor.exe",
          size: 3.1e8,
          modified: now - 400 * DAY,
          kind: "apps",
        },
        {
          path: `${home}/Downloads/distro.iso`,
          name: "distro.iso",
          size: 5.9e9,
          modified: now - 200 * DAY,
          kind: "archives",
        },
      ].filter((f) => now - f.modified >= Number(a.months) * 30 * DAY),
    largest_files: () => bigFiles,
    search_files: () => bigFiles.map((f) => ({ ...f, isDir: false })),
    junk_scan: () => junk,
    cancel_junk_scan: () => null,
    junk_preview: () => ({ freed: 2.4e9, removed: 41_200, skipped: 0, failed: 0 }),
    junk_clean: (a) => ({ freed: (a.ids as string[]).length * 1e9, removed: 900, skipped: 0, failed: 0 }),
    find_duplicates: () => dupes,
    cancel_duplicates: () => null,
    find_empty: () => [
      { path: `${home}/vazia`, kind: "folder" },
      { path: `${home}/link-quebrado`, kind: "link" },
    ],
    find_worktrees: () => [
      worktree(`${home}/repo-wt1`, "synced", null),
      worktree(`${home}/repo-wt2`, "recoverable", "2 arquivos alterados", { changes: 2 }),
      worktree(`${home}/repo-wt3`, "definitive", "HEAD destacado com commits sem branch"),
      worktree(`${home}/repo-wt4`, "never", "Worktree travado"),
    ],
    delete_paths: (a) => deleteReport(a.paths as string[], Boolean(a.permanent)),
    find_vdisks: () => [
      { path: "C:/Users/demo/AppData/Local/Docker/wsl/disk/docker_data.vhdx", label: "Docker Desktop", size: 64e9 },
    ],
    compact_vdisk: () => ({ before: 64e9, after: 23e9 }),
    restore_last: () => {
      if (!lastTrashed.length) throw "Nada para desfazer: a última limpeza não foi para a Lixeira.";
      const restored = lastTrashed;
      lastTrashed = [];
      return { restored, failed: [] };
    },
    delete_broken_links: (a) => ({ freed: 0, deleted: a.paths, failed: [] }),
    delete_worktrees: (a) => ({ freed: 3e8, removed: a.paths, failed: [], warnings: [] }),
    "plugin:dialog|message": (a) => {
      recorder.dialogs.push(String(a.message));
      // Same shape `@tauri-apps/plugin-dialog` sends: custom labels or the plain OK/Cancel pair.
      const buttons = a.buttons as { OkCancelCustom?: [string, string] } | string | undefined;
      const [ok, cancel] = (typeof buttons === "object" && buttons.OkCancelCustom) || ["Ok", "Cancel"];
      return options.dialog === "cancel" ? cancel : ok;
    },
    "plugin:app|version": () => "0.0.0-test",
    "plugin:updater|check": () => null,
    "plugin:autostart|is_enabled": () => false,
    "plugin:autostart|enable": () => null,
    "plugin:autostart|disable": () => null,
    "plugin:notification|is_permission_granted": () => true,
    "plugin:notification|request_permission": () => "granted",
    "plugin:notification|notify": () => null,
    "plugin:event|listen": () => 1,
    "plugin:event|unlisten": () => null,
  };

  const recorder: IpcRecorder = { calls: [], dialogs: [], unmocked: [] };
  let nextCallback = 0;
  const w = window as unknown as Record<string, unknown>;
  w.__IPC__ = recorder;
  w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
  w.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    transformCallback: (callback: unknown) => {
      nextCallback += 1;
      w[`_${nextCallback}`] = callback;
      return nextCallback;
    },
    unregisterCallback: () => undefined,
    convertFileSrc: (path: string) => path,
    invoke: async (cmd: string, args: Args = {}) => {
      recorder.calls.push({ cmd, args });
      if (options.answers && cmd in options.answers) return options.answers[cmd];
      const handler = handlers[cmd];
      if (!handler) {
        recorder.unmocked.push(cmd);
        return null;
      }
      return handler(args);
    },
  };
}
