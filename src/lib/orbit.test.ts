import { describe, expect, test } from "bun:test";
import { countFiles, groupBySource, type OrbitItem, planOrbit, queuedOutsideMarks } from "./orbit";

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

  test("a marked worktree goes only through delete_worktrees, never delete_paths", () => {
    const plan = planOrbit(["/W"], [{ ...item("/W", "worktree"), optIn: "local" }]);
    expect(plan.paths).toEqual([]);
    expect(plan.worktrees).toEqual([{ path: "/W", optIn: "local" }]);
  });

  test("a marked link goes only through delete_broken_links, never delete_paths", () => {
    const plan = planOrbit(["/L"], [item("/L", "link", "Vazios")]);
    expect(plan.paths).toEqual([]);
    expect(plan.links).toEqual(["/L"]);
  });

  test("a worktree keeps the level it was picked with", () => {
    const plan = planOrbit([], [{ ...item("/w", "worktree"), optIn: "definitive" }]);
    expect(plan.worktrees).toEqual([{ path: "/w", optIn: "definitive" }]);
  });
});

describe("queuedOutsideMarks", () => {
  test("a queued child of a marked folder is excluded (the backend frees it with the folder)", () => {
    const kept = queuedOutsideMarks([item("/a/F/big.iso", "path")], ["/a/F"]);
    expect(kept).toEqual([]);
  });

  test("a sibling sharing a name prefix with a marked path is kept", () => {
    const kept = queuedOutsideMarks([item("/a/foo", "path")], ["/a/fo"]);
    expect(kept.map((i) => i.path)).toEqual(["/a/foo"]);
  });

  test("an exact match of a marked path is excluded", () => {
    expect(queuedOutsideMarks([item("/a/F", "path")], ["/a/F"])).toEqual([]);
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

describe("countFiles", () => {
  test("a deleted folder counts the files it held, not one per path", () => {
    const files = new Map([["/r/app/node_modules", 20000]]);
    expect(countFiles(["/r/app/node_modules"], files)).toBe(20000);
  });

  test("a path that failed to delete is not counted", () => {
    const files = new Map([
      ["/r/gone", 3],
      ["/r/kept", 5000],
    ]);
    expect(countFiles(["/r/gone"], files)).toBe(3);
  });

  test("an item without a known count is one file", () => {
    expect(countFiles(["/r/link", "/r/big.iso"], new Map([["/r/big.iso", undefined]]))).toBe(2);
  });
});
