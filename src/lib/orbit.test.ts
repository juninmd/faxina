import { describe, expect, test } from "bun:test";
import { groupBySource, type OrbitItem, planOrbit, trayItems } from "./orbit";

const item = (path: string, route: OrbitItem["route"], source = "Grandes"): OrbitItem => ({
  path,
  name: path,
  size: 1,
  color: "#fff",
  route,
  source,
});

describe("planOrbit", () => {
  test("each route goes to its own command", () => {
    const plan = planOrbit(
      ["/map/a"],
      [item("/big/b", "path"), item("/x/link", "link", "Vazios"), item("/repo/wt", "worktree", "Repositórios")],
    );
    expect(plan.paths).toEqual(["/map/a", "/big/b"]);
    expect(plan.links).toEqual(["/x/link"]);
    expect(plan.worktrees).toEqual([{ path: "/repo/wt", optIn: "synced" }]);
  });

  test("a path marked in the map and queued by a panel is removed once", () => {
    expect(planOrbit(["/same"], [item("/same", "path")]).paths).toEqual(["/same"]);
  });

  test("links and worktrees never reach delete_paths", () => {
    const plan = planOrbit([], [item("/l", "link"), item("/w", "worktree")]);
    expect(plan.paths).toEqual([]);
  });

  test("a worktree keeps the level it was picked with", () => {
    const plan = planOrbit([], [{ ...item("/w", "worktree"), optIn: "definitive" }]);
    expect(plan.worktrees).toEqual([{ path: "/w", optIn: "definitive" }]);
  });
});

test("groupBySource keeps first-seen order", () => {
  const g = groupBySource([
    item("1", "path", "Duplicatas"),
    item("2", "path", "Grandes"),
    item("3", "path", "Duplicatas"),
  ]);
  expect(g.map(([s, l]) => [s, l.length])).toEqual([
    ["Duplicatas", 2],
    ["Grandes", 1],
  ]);
});

describe("trayItems", () => {
  const mark = (path: string, size: number) => ({ path, size });

  test("a path marked in the map and queued by a panel is counted once", () => {
    const marks = [mark("/same", 700)];
    const queued = [{ ...item("/same", "path"), size: 700 }];
    const tray = trayItems(
      marks.map((m) => m.path),
      queued,
    );
    expect(marks.length + tray.length).toBe(1);
    expect(marks.reduce((s, m) => s + m.size, 0) + tray.reduce((s, q) => s + q.size, 0)).toBe(700);
  });

  test("a distinct queued path is still counted", () => {
    const marks = [mark("/map", 100)];
    const queued = [
      { ...item("/map", "path"), size: 100 },
      { ...item("/panel", "path"), size: 50 },
    ];
    const tray = trayItems(
      marks.map((m) => m.path),
      queued,
    );
    expect(tray.map((q) => q.path)).toEqual(["/panel"]);
    expect(marks.length + tray.length).toBe(2);
  });
});
