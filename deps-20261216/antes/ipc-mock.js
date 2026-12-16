(() => {
  // test/ipc-mock.ts
  function installIpcMock(options = {}) {
    const DAY = 86400;
    const now = 1765000000;
    const home = "/home/demo";
    const file = (name, path, size, kind, reclaimable = false) => ({
      name,
      path,
      size,
      files: 1,
      modified: now - 90 * DAY,
      kind,
      isDir: false,
      grouped: false,
      reclaimable,
      children: []
    });
    const dir = (name, path, kind, children, reclaimable = false) => ({
      ...file(name, path, children.reduce((s, c) => s + c.size, 0), kind, reclaimable),
      files: children.length,
      isDir: true,
      modified: now,
      children
    });
    const tree = dir("demo", home, "other", [
      dir("videos", `${home}/videos`, "media", [file("ferias.mp4", `${home}/videos/ferias.mp4`, 2100000000, "media")]),
      dir("isos", `${home}/isos`, "archives", [file("linux.iso", `${home}/isos/linux.iso`, 4700000000, "archives")]),
      dir("node_modules", `${home}/app/node_modules`, "build", [file("pkg.js", `${home}/app/node_modules/pkg.js`, 1400000000, "build", true)], true)
    ]);
    const find = (node, path) => node.path === path ? node : node.children.map((c) => find(c, path)).find(Boolean);
    const junk = {
      scanId: 7,
      groups: ["Navegadores", "Desenvolvimento", "Sistema"],
      items: [
        {
          id: "npm",
          label: "Cache do npm",
          group: "Desenvolvimento",
          size: 2100000000,
          files: 40000,
          paths: [`${home}/.npm`]
        },
        { id: "tmp", label: "Arquivos temporários", group: "Sistema", size: 300000000, files: 1200, paths: ["/tmp"] },
        {
          id: "hf",
          label: "Modelos Hugging Face",
          group: "Desenvolvimento",
          size: 14000000000,
          files: 20,
          paths: [`${home}/.cache/huggingface`],
          caution: "Modelos baixados: o próximo uso baixa de novo."
        }
      ]
    };
    const dupes = {
      cancelled: false,
      truncated: false,
      groups: [
        {
          hash: "aa",
          size: 500000000,
          files: [
            { path: `${home}/fotos/a.jpg`, modified: now - 3 * DAY },
            { path: `${home}/backup/a.jpg`, modified: now - 2 * DAY },
            { path: `${home}/old/a.jpg`, modified: now - DAY }
          ]
        },
        {
          hash: "bb",
          size: 20000000,
          files: [
            { path: `${home}/x/b.pdf`, modified: now - 5 * DAY },
            { path: `${home}/y/b.pdf`, modified: now - DAY }
          ]
        }
      ]
    };
    const worktree = (path, allowance, reason, extra = {}) => ({
      path,
      kind: "worktree",
      branch: "feat/x",
      head: "abc1234",
      modified: now - 10 * DAY,
      size: 300000000,
      files: 900,
      ignored: 0,
      allowance,
      reason,
      ahead: 0,
      changes: 0,
      ...extra
    });
    const failing = new Set(options.failPaths ?? []);
    let lastTrashed = [];
    const deleteReport = (paths, permanent) => {
      const deleted = paths.filter((p) => !failing.has(p));
      if (!permanent && deleted.length)
        lastTrashed = deleted;
      return {
        freed: deleted.length * 1e8,
        deleted,
        failed: paths.filter((p) => failing.has(p)).map((path) => ({ path, error: "Em uso por Word" }))
      };
    };
    const handlers = {
      home_dir: () => home,
      list_disks: () => [{ mount: "/", total: 512000000000, free: 83000000000, readOnly: false }],
      disk_info: () => ({ mount: "/", total: 512000000000, free: 83000000000, readOnly: false }),
      recycle_bin_info: () => ({ bytes: 3200000000, items: 412 }),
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
          { takenAt: now - 60 * DAY, total: 160000000000 },
          { takenAt: now - 30 * DAY, total: 166000000000 },
          { takenAt: now, total: 171000000000 }
        ],
        steps: [
          { delta: 6000000000, grown: [{ path: `${home}/videos`, before: 1e9, beforeKnown: true, after: 5000000000, growth: 4000000000 }] },
          { delta: 5000000000, grown: [{ path: `${home}/videos`, before: 5000000000, beforeKnown: true, after: 8000000000, growth: 3000000000 }] }
        ],
        steady: [`${home}/videos`]
      }),
      forgotten_downloads: (a) => [
        {
          path: `${home}/Downloads/setup-editor.exe`,
          name: "setup-editor.exe",
          size: 310000000,
          modified: now - 400 * DAY,
          kind: "apps"
        },
        {
          path: `${home}/Downloads/distro.iso`,
          name: "distro.iso",
          size: 5900000000,
          modified: now - 200 * DAY,
          kind: "archives"
        }
      ].filter((f) => now - f.modified >= Number(a.months) * 30 * DAY),
      largest_files: () => [],
      search_files: () => [],
      junk_scan: () => junk,
      cancel_junk_scan: () => null,
      junk_preview: () => ({ freed: 2400000000, removed: 41200, skipped: 0, failed: 0 }),
      junk_clean: (a) => ({ freed: a.ids.length * 1e9, removed: 900, skipped: 0, failed: 0 }),
      find_duplicates: () => dupes,
      cancel_duplicates: () => null,
      find_empty: () => [
        { path: `${home}/vazia`, kind: "folder" },
        { path: `${home}/link-quebrado`, kind: "link" }
      ],
      find_worktrees: () => [
        worktree(`${home}/repo-wt1`, "synced", null),
        worktree(`${home}/repo-wt2`, "recoverable", "2 arquivos alterados", { changes: 2 }),
        worktree(`${home}/repo-wt3`, "definitive", "HEAD destacado com commits sem branch"),
        worktree(`${home}/repo-wt4`, "never", "Worktree travado")
      ],
      delete_paths: (a) => deleteReport(a.paths, Boolean(a.permanent)),
      find_vdisks: () => [
        { path: "C:/Users/demo/AppData/Local/Docker/wsl/disk/docker_data.vhdx", label: "Docker Desktop", size: 64000000000 }
      ],
      compact_vdisk: () => ({ before: 64000000000, after: 23000000000 }),
      restore_last: () => {
        if (!lastTrashed.length)
          throw "Nada para desfazer: a última limpeza não foi para a Lixeira.";
        const restored = lastTrashed;
        lastTrashed = [];
        return { restored, failed: [] };
      },
      delete_broken_links: (a) => ({ freed: 0, deleted: a.paths, failed: [] }),
      delete_worktrees: (a) => ({ freed: 300000000, removed: a.paths, failed: [], warnings: [] }),
      "plugin:dialog|message": (a) => {
        recorder.dialogs.push(String(a.message));
        const buttons = a.buttons;
        const [ok, cancel] = typeof buttons === "object" && buttons.OkCancelCustom || ["Ok", "Cancel"];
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
      "plugin:event|unlisten": () => null
    };
    const recorder = { calls: [], dialogs: [], unmocked: [] };
    let nextCallback = 0;
    const w = window;
    w.__IPC__ = recorder;
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {
      return;
    } };
    w.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
      transformCallback: (callback) => {
        nextCallback += 1;
        w[`_${nextCallback}`] = callback;
        return nextCallback;
      },
      unregisterCallback: () => {
        return;
      },
      convertFileSrc: (path) => path,
      invoke: async (cmd, args = {}) => {
        recorder.calls.push({ cmd, args });
        const handler = handlers[cmd];
        if (!handler) {
          recorder.unmocked.push(cmd);
          return null;
        }
        return handler(args);
      }
    };
  }

  // ../../scripts-faxina/mock-entry.ts
  installIpcMock({});
})();
