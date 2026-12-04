import { describe, expect, test } from "bun:test";
import { groupBySource, type OrbitItem, planOrbit } from "./orbit";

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
