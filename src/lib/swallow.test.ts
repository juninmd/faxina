import { describe, expect, test } from "bun:test";
import type { Rule } from "../domain";
import type { Mark } from "./marks";
import { type OrbitItem, planOrbit } from "./orbit";
import { type Remover, runSwallow, type SwallowInput } from "./swallow";

const mark = (path: string, size = 10): Mark => ({ path, name: path, size, kind: "other", files: 1 });
const item = (path: string, route: OrbitItem["route"], optIn?: OrbitItem["optIn"]): OrbitItem => ({
  path,
  name: path,
  size: 5,
  color: "#fff",
  route,
  source: "Grandes",
  files: 1,
  optIn,
});

/** Records every call; each command removes what it was given unless told to throw. */
function fakeRemover(throwOn: string[] = []) {
  const calls: unknown[][] = [];
  const guard = (name: string) => {
    if (throwOn.includes(name)) throw new Error(`${name} falhou`);
  };
  const remover: Remover = {
    deletePaths: async (paths, permanent) => {
      calls.push(["deletePaths", paths, permanent]);
      guard("deletePaths");
      return { freed: 10 * paths.length, deleted: paths, failed: [] };
    },
    deleteBrokenLinks: async (paths) => {
      calls.push(["deleteBrokenLinks", paths]);
      guard("deleteBrokenLinks");
      return { freed: 0, deleted: paths, failed: [] };
    },
    deleteWorktrees: async (paths, optIn) => {
      calls.push(["deleteWorktrees", paths, optIn]);
      guard("deleteWorktrees");
      return { freed: 5 * paths.length, removed: paths, failed: [], warnings: [] };
    },
    junkClean: async (ids, skip, permanent, scanId) => {
      calls.push(["junkClean", ids, skip, permanent, scanId]);
      guard("junkClean");
      return { freed: 100, removed: 3, skipped: 0, failed: 0 };
    },
  };
  return { remover, calls };
}

function input(over: Partial<SwallowInput> & { marks?: Mark[]; items?: OrbitItem[] } = {}): SwallowInput {
  const marked = new Map((over.marks ?? []).map((m) => [m.path, m]));
  const queued = new Map((over.items ?? []).map((q) => [q.path, q]));
  return {
    plan: planOrbit(marked.keys(), queued.values()),
    marked,
    queued,
    batch: [],
    destination: "trash",
    scanId: () => 7,
    skips: () => [],
    forget: () => {},
    ...over,
  };
}

const cache = { id: "npm", size: 100 } as Rule;

describe("runSwallow", () => {
  test("worktrees go out per opt-in and always count as trashed, even on a permanent delete", async () => {
    const { remover, calls } = fakeRemover();
    const items = [item("/wt/a", "worktree", "synced"), item("/wt/b", "worktree", "local"), item("/l", "link")];
    const out = await runSwallow(input({ marks: [mark("/m")], items, destination: "permanent" }), remover);
    expect(calls).toEqual([
      ["deletePaths", ["/m"], true],
      ["deleteBrokenLinks", ["/l"]],
      ["deleteWorktrees", ["/wt/a"], "synced"],
      ["deleteWorktrees", ["/wt/b"], "local"],
    ]);
    expect(out.freed).toBe(20);
    expect(out.notice).toContain("enviados à Lixeira");
    expect(out.notice).toContain("excluídos definitivamente");
  });

  test("a failing step keeps what the earlier ones removed and still cleans the caches", async () => {
    const { remover, calls } = fakeRemover(["deleteBrokenLinks"]);
    let forgotten: string[] = [];
    const out = await runSwallow(
      input({
        marks: [mark("/m")],
        items: [item("/l", "link")],
        batch: [cache],
        forget: (gone) => {
          forgotten = [...gone];
        },
      }),
      remover,
    );
    expect(forgotten).toEqual(["/m"]);
    expect(calls.at(-1)?.[0]).toBe("junkClean");
    expect(out.freed).toBe(110);
    expect(out.failed).toBe(1);
    expect(out.reason).toContain("deleteBrokenLinks falhou");
  });

  test("only map marks sent to the trash can be undone", async () => {
    const { remover } = fakeRemover();
    const trash = await runSwallow(input({ marks: [mark("/m")] }), remover);
    expect(trash.undoable).toBe(true);
    expect(trash.partialUndo).toBe(false);
    // With caches in the same swallow, the undo only covers the files.
    const mixed = await runSwallow(input({ marks: [mark("/m")], batch: [cache] }), remover);
    expect(mixed.partialUndo).toBe(true);
    const permanent = await runSwallow(input({ marks: [mark("/m")], destination: "permanent" }), remover);
    expect(permanent.undoable).toBe(false);
    // Links and worktrees have no undo: their removal is not what `restore_last` remembers.
    const links = await runSwallow(input({ items: [item("/l", "link")] }), remover);
    expect(links.undoable).toBe(false);
    // They weigh nothing: "0 B enviados à Lixeira" would be wrong twice.
    expect(links.notice).toBe("1 item removido.");
  });

  test("caches are refused without a current analysis, before anything is removed", async () => {
    const { remover, calls } = fakeRemover();
    const run = runSwallow(input({ marks: [mark("/m")], batch: [cache], scanId: () => null }), remover);
    await expect(run).rejects.toThrow("Analise novamente");
    expect(calls).toEqual([]);
  });

  test("the skips and the analysis ticket travel to junk_clean", async () => {
    const { remover, calls } = fakeRemover();
    const skips = (ids: string[]) => ids.map((id): [string, string] => [id, "/left/out"]);
    await runSwallow(input({ batch: [cache], skips, scanId: () => 9 }), remover);
    expect(calls).toEqual([["junkClean", ["npm"], [["npm", "/left/out"]], false, 9]]);
  });
});
