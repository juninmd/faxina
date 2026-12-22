import { describe, expect, test } from "bun:test";
import {
  addToTotals,
  BASE_RULES,
  createReport,
  DEFAULT_SETTINGS,
  EMPTY_TOTALS,
  isCleanupDue,
  mergeRulesWithScan,
  nextCleanup,
  optional,
  type Report,
  type Rule,
  readHistory,
  readSettings,
  readTotals,
  recommended,
  recordsCleanup,
  ruleOwner,
  saveHistory,
  saveSettings,
  saveTotals,
  shareSummary,
  skipPairs,
  TOTALS_KEY,
  totalSize,
  withoutSkipped,
} from "./domain";
import type { JunkItem } from "./lib/api";

const store = new Map<string, string>();
const storageMock: Storage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => store.set(k, String(v)),
  removeItem: (k: string) => store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};
Object.defineProperty(globalThis, "localStorage", {
  value: storageMock,
  writable: true,
});

describe("domain logic", () => {
  test("BASE_RULES contains valid rules and offline is blocked", () => {
    expect(BASE_RULES.length).toBeGreaterThan(10);
    const offline = BASE_RULES.find((r) => r.id === "offline");
    expect(offline).toBeDefined();
    expect(offline?.blocked).toBe(true);
  });

  test("mergeRulesWithScan updates size, files and path", () => {
    const items: JunkItem[] = [
      {
        id: "chrome",
        label: "Google Chrome",
        group: "Navegadores",
        size: 1024 * 1024 * 50,
        files: 120,
        paths: ["C:\\AppData\\Chrome\\Cache"],
      },
      {
        id: "custom_app",
        label: "Custom App",
        group: "Aplicativos",
        size: 1024 * 500,
        files: 15,
        paths: ["C:\\AppData\\CustomApp\\Cache"],
      },
    ];

    const merged = mergeRulesWithScan(items);
    const chrome = merged.find((r) => r.id === "chrome");
    expect(chrome?.size).toBe(1024 * 1024 * 50);
    expect(chrome?.files).toBe(120);
    expect(chrome?.path).toBe("C:\\AppData\\Chrome\\Cache");

    const custom = merged.find((r) => r.id === "custom_app");
    expect(custom).toBeDefined();
    expect(custom?.size).toBe(1024 * 500);
  });

  test("outside Windows, rules that point to AppData only show up when the scan found them", () => {
    const npm: JunkItem = { id: "npm", label: "npm", group: "Desenvolvimento", size: 1, files: 1, paths: ["/h/.npm"] };
    const linux = mergeRulesWithScan([npm], false);
    expect(linux.some((r) => r.path.startsWith("AppData"))).toBe(false);
    expect(linux.find((r) => r.id === "npm")?.path).toBe("/h/.npm");
    expect(linux.some((r) => r.id === "cargo")).toBe(true);
    expect(mergeRulesWithScan([npm], true)).toHaveLength(BASE_RULES.length);
  });

  test("what is optional is never part of what is recommended", () => {
    const rules = [
      { ...BASE_RULES[0], id: "a", size: 5 },
      { ...BASE_RULES[0], id: "b", size: 7, caution: "baixa de novo" },
      { ...BASE_RULES[0], id: "c", size: 9, caution: "baixa de novo" },
    ];
    const settings = { ...DEFAULT_SETTINGS, excluded: ["c"] };
    expect(optional(rules, settings).map((r) => r.id)).toEqual(["b"]);
    expect(recommended(rules, settings).map((r) => r.id)).toEqual(["a"]);
  });

  test("an item without a known program shows its category, not its own name twice", () => {
    expect(ruleOwner({ ...BASE_RULES[0], app: "Miniaturas", name: "Miniaturas" })).toBe("Sistema");
    expect(ruleOwner(BASE_RULES[0])).toBe("Windows");
  });

  test("opt-in items from the scan carry their warning and are never recommended", () => {
    const items: JunkItem[] = [
      {
        id: "ollama-models",
        label: "Modelos do Ollama",
        group: "Desenvolvimento",
        size: 1024 * 1024 * 1024 * 8,
        files: 4,
        paths: ["/home/u/.ollama/models"],
        caution: "Modelos que você baixou. Voltam a ser baixados quando usar.",
      },
    ];
    const merged = mergeRulesWithScan(items);
    const ollama = merged.find((r) => r.id === "ollama-models");
    expect(ollama?.caution).toContain("baixou");
    expect(recommended(merged, DEFAULT_SETTINGS).some((r) => r.id === "ollama-models")).toBe(false);
  });

  test("review keeps every location across drives and leaves project dependencies unticked", () => {
    const paths = ["C:/Projects/one/node_modules", "D:/Projects/two/node_modules"];
    const merged = mergeRulesWithScan([
      {
        id: "project-node-deps",
        label: "Dependências Node",
        group: "Desenvolvimento",
        size: 300,
        files: 2,
        paths,
        caution: "Será preciso reinstalar as dependências.",
      },
      {
        id: "project-node-caches",
        label: "Caches Node",
        group: "Desenvolvimento",
        size: 100,
        files: 1,
        paths: ["D:/Projects/two/.next/cache"],
      },
    ]);
    expect(merged.find((r) => r.id === "project-node-deps")?.paths).toEqual(paths);
    expect(recommended(merged, DEFAULT_SETTINGS).map((r) => r.id)).toEqual(["project-node-caches"]);
  });

  test("recommended filters out 0-size, blocked, busy, caution, and excluded items", () => {
    const testRules: Rule[] = [
      {
        id: "r1",
        name: "Normal 1",
        app: "App1",
        group: "Sistema",
        size: 1000,
        files: 10,
        path: "/p1",
        consequence: "Safe",
      },
      {
        id: "r2",
        name: "Empty",
        app: "App2",
        group: "Sistema",
        size: 0,
        files: 0,
        path: "/p2",
        consequence: "Safe",
      },
      {
        id: "r3",
        name: "Caution",
        app: "App3",
        group: "Sistema",
        size: 500,
        files: 5,
        path: "/p3",
        consequence: "Safe",
        caution: "Slow reboot",
      },
      {
        id: "r4",
        name: "Busy",
        app: "App4",
        group: "Sistema",
        size: 800,
        files: 8,
        path: "/p4",
        consequence: "Safe",
        busy: true,
      },
      {
        id: "r5",
        name: "Blocked",
        app: "App5",
        group: "Sistema",
        size: 600,
        files: 6,
        path: "/p5",
        consequence: "Safe",
        blocked: true,
      },
      {
        id: "r6",
        name: "Excluded",
        app: "App6",
        group: "Sistema",
        size: 400,
        files: 4,
        path: "/p6",
        consequence: "Safe",
      },
    ];

    const settings = {
      ...DEFAULT_SETTINGS,
      excluded: ["r6"],
    };

    const rec = recommended(testRules, settings);
    expect(rec.map((r) => r.id)).toEqual(["r1"]);
    expect(totalSize(rec)).toBe(1000);
  });

  test("createReport generates valid Report for trash and permanent", () => {
    const testRules: Rule[] = [
      {
        id: "r1",
        name: "Rule 1",
        app: "App1",
        group: "Sistema",
        size: 1000,
        files: 5,
        path: "/p1",
        consequence: "Safe",
      },
    ];

    const repTrash = createReport(testRules, "trash", 1000, 0, 5);
    expect(repTrash.destination).toBe("trash");
    expect(repTrash.trashed).toBe(1000);
    expect(repTrash.permanent).toBe(0);
    expect(repTrash.removed).toBe(1000);
    expect(repTrash.observed).toBe(0);
    expect(repTrash.files).toBe(5);

    const repPerm = createReport(testRules, "permanent", 1000, 0, 5);
    expect(repPerm.destination).toBe("permanent");
    expect(repPerm.trashed).toBe(0);
    expect(repPerm.permanent).toBe(1000);
    expect(repPerm.removed).toBe(1000);
    expect(repPerm.observed).toBe(1000);

    // Worktrees and links went to the trash even in a permanent swallow: they free nothing yet.
    const mixed = createReport(testRules, "permanent", 3000, 0, 5, 2000);
    expect(mixed.permanent).toBe(1000);
    expect(mixed.trashed).toBe(2000);
    expect(mixed.observed).toBe(1000);
  });

  test("settings and history fallback gracefully when localStorage has invalid data", () => {
    localStorage.clear();
    expect(readSettings()).toEqual(DEFAULT_SETTINGS);
    expect(readHistory()).toEqual([]);

    localStorage.setItem("faxina-settings-v1", "invalid json");
    expect(readSettings()).toEqual(DEFAULT_SETTINGS);

    localStorage.setItem("faxina-settings-v1", JSON.stringify("not-an-object"));
    expect(readSettings()).toEqual(DEFAULT_SETTINGS);

    localStorage.setItem("faxina-settings-v1", JSON.stringify({ frequency: "InvalidFreq", time: "invalid-time" }));
    expect(readSettings().frequency).toBe("Semanal");
    expect(readSettings().time).toBe("18:00");

    localStorage.setItem("faxina-history-v1", JSON.stringify([{ id: "1", invalid: true }]));
    expect(readHistory()).toEqual([]);

    localStorage.setItem("faxina-history-v1", JSON.stringify("not-an-array"));
    expect(readHistory()).toEqual([]);
  });

  test("saveSettings and saveHistory persist correctly", () => {
    const s = {
      excluded: ["test_id"],
      schedule: true,
      frequency: "Mensal",
      time: "20:30",
      reminder: false,
      background: true,
      lowDisk: 15,
    };
    expect(saveSettings(s)).toBe(true);
    expect(readSettings()).toEqual(s);
    // A stored limit the screen cannot show falls back to the default instead of a silent off.
    expect(saveSettings({ ...s, lowDisk: 37 })).toBe(true);
    expect(readSettings().lowDisk).toBe(10);

    const h = [
      {
        id: "rep-1",
        date: new Date().toISOString(),
        selected: 500,
        removed: 500,
        trashed: 0,
        permanent: 500,
        observed: 500,
        skipped: 0,
        files: 3,
        destination: "permanent" as const,
      },
    ];
    expect(saveHistory(h)).toBe(true);
    expect(readHistory()).toEqual(h);

    // A partial cleanup keeps its failures across restarts; a bad failure count drops the entry.
    const partial = [{ ...h[0], failed: 2, reason: "Em uso por Word" }];
    expect(saveHistory(partial)).toBe(true);
    expect(readHistory()).toEqual(partial);
    expect(saveHistory([{ ...h[0], failed: -1 }])).toBe(true);
    expect(readHistory()).toEqual([]);
  });

  const reportAt = (iso: string): Report => ({
    id: iso,
    date: iso,
    selected: 1,
    removed: 1,
    trashed: 0,
    permanent: 1,
    observed: 1,
    skipped: 0,
    files: 1,
    destination: "permanent",
  });
  const DAY = 24 * 3600 * 1000;

  test("the weekly reminder is due only after seven days", () => {
    const settings = { ...DEFAULT_SETTINGS, schedule: true, frequency: "Semanal", time: "09:30" };
    expect(nextCleanup({ ...settings, schedule: false }, [])).toBeNull();
    expect(nextCleanup(settings, []), "no cleanup to count from").toBeNull();

    const last = new Date("2026-10-01T12:00:00");
    const history = [reportAt(last.toISOString())];
    const next = nextCleanup(settings, history);
    expect(next?.getHours()).toBe(9);
    expect(next?.getMinutes()).toBe(30);

    expect(isCleanupDue(settings, history, new Date(last.getTime() + DAY))).toBe(false);
    expect(isCleanupDue(settings, history, new Date(last.getTime() + 8 * DAY))).toBe(true);
  });

  test("the monthly reminder waits thirty days and starts from the newest cleanup", () => {
    const settings = { ...DEFAULT_SETTINGS, schedule: true, frequency: "Mensal", time: "18:00" };
    const newest = new Date("2026-09-10T10:00:00");
    const history = [reportAt(newest.toISOString()), reportAt("2026-01-10T10:00:00")];

    expect(isCleanupDue(settings, history, new Date(newest.getTime() + 29 * DAY))).toBe(false);
    expect(isCleanupDue(settings, history, new Date(newest.getTime() + 31 * DAY))).toBe(true);
  });

  test("a partial cleanup keeps its failures and counts every picked byte", () => {
    // Two caches failed (program open) next to 3 GB of map marks: the result must not read "all done".
    const rep = createReport([], "trash", 1000, 3, 900, 0, { selected: 3000, failed: 2, reason: "Feche o Chrome" });
    expect(rep.selected).toBe(3000);
    expect([rep.failed, rep.reason, rep.skipped]).toEqual([2, "Feche o Chrome", 3]);
    expect("failed" in createReport([], "trash", 1000, 0, 9)).toBe(false);
  });

  test("a swallow that removed nothing is not recorded, so the reminder keeps its date", () => {
    // Everything failed or was in use: no items and no bytes went away.
    expect(recordsCleanup(createReport([], "trash", 0, 4, 0))).toBe(false);
    // Removed items that freed no bytes (empty folders) still count as a cleanup.
    expect(recordsCleanup(createReport([], "trash", 0, 0, 3))).toBe(true);
    expect(recordsCleanup(createReport([], "permanent", 2048, 0, 1))).toBe(true);
  });
});

describe("shareSummary", () => {
  const fmt = (b: number) => `${b} B`;
  const base = createReport([], "trash", 0, 0, 0);

  test("prefers the space actually freed", () => {
    expect(shareSummary({ ...base, observed: 10, trashed: 5 }, fmt)).toBe("Liberei 10 B do meu disco com a Faxina.");
  });

  test("falls back to what went to the trash", () => {
    expect(shareSummary({ ...base, observed: 0, trashed: 5 }, fmt)).toBe("Enviei 5 B à Lixeira com a Faxina.");
  });

  test("says nothing when nothing changed", () => {
    expect(shareSummary({ ...base, observed: 0, trashed: 0 }, fmt)).toBeUndefined();
  });
});

describe("lifetime totals", () => {
  const rep = (date: string, removed: number, destination: Report["destination"]): Report => ({
    id: date,
    date,
    selected: removed,
    removed,
    trashed: destination === "trash" ? removed : 0,
    permanent: destination === "permanent" ? removed : 0,
    observed: destination === "permanent" ? removed : 0,
    skipped: 0,
    files: 2,
    destination,
  });

  test("totals keep counting past the 12 reports the history holds", () => {
    let t = EMPTY_TOTALS;
    for (let i = 0; i < 20; i++) t = addToTotals(t, rep(new Date(2026, 0, i + 1).toISOString(), 10, "permanent"));
    expect(t.cleanups).toBe(20);
    expect(t.removed).toBe(200);
    expect(t.observed).toBe(200);
    expect(t.files).toBe(40);
    expect(t.since).toBe(new Date(2026, 0, 1).toISOString());
  });

  test("trash counts as removed but never as freed disk space", () => {
    const t = addToTotals(EMPTY_TOTALS, rep("2026-01-01T00:00:00.000Z", 50, "trash"));
    expect(t.removed).toBe(50);
    expect(t.observed).toBe(0);
  });

  test("readTotals seeds from history when nothing is saved and survives a round trip", () => {
    localStorage.removeItem(TOTALS_KEY);
    const history = [rep("2026-02-01T00:00:00.000Z", 5, "trash"), rep("2026-01-01T00:00:00.000Z", 7, "permanent")];
    const seeded = readTotals(history);
    expect(seeded).toMatchObject({ cleanups: 2, removed: 12, observed: 7, since: "2026-01-01T00:00:00.000Z" });
    expect(saveTotals({ ...seeded, cleanups: 99 })).toBe(true);
    expect(readTotals([]).cleanups).toBe(99);
    localStorage.setItem(TOTALS_KEY, JSON.stringify({ cleanups: -1 }));
    expect(readTotals(history).cleanups).toBe(2);
  });
});

describe("withoutSkipped", () => {
  const rule = {
    ...BASE_RULES[0],
    size: 30,
    files: 3,
    locations: [
      { path: "a", size: 10, files: 1 },
      { path: "b", size: 20, files: 2 },
    ],
  };

  test("recounts size and files from the locations kept", () => {
    const kept = withoutSkipped(rule, ["b"]);
    expect(kept?.size).toBe(10);
    expect(kept?.files).toBe(1);
    expect(kept?.paths).toEqual(["a"]);
  });

  test("is null once every location is left out, and the rule itself when none is", () => {
    expect(withoutSkipped(rule, ["a", "b"])).toBeNull();
    expect(withoutSkipped(rule, [])).toBe(rule);
    expect(withoutSkipped(rule, ["elsewhere"])).toBe(rule);
  });

  test("skip pairs only cover the picked ids", () => {
    expect(skipPairs(["x"], { x: ["a"], y: ["b"] })).toEqual([["x", "a"]]);
  });
});
