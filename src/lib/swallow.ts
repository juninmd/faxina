import { createReport, type Report, type Rule } from "../domain";
import type { api, JunkSkip } from "./api";
import { countOf, formatBytes, sentText } from "./format";
import type { Mark } from "./marks";
import { countFiles, type OrbitItem, type OrbitPlan } from "./orbit";
import { byOptIn } from "./worktrees";

/** The backend commands a swallow may call; injected so the routing can be tested without Tauri. */
export type Remover = Pick<typeof api, "deletePaths" | "deleteBrokenLinks" | "deleteWorktrees" | "junkClean">;

export interface SwallowInput {
  /** `planOrbit` of the marks and queued items below. */
  plan: OrbitPlan;
  marked: ReadonlyMap<string, Mark>;
  queued: ReadonlyMap<string, OrbitItem>;
  /** Cache rules picked in the review, already without the locations left out. */
  batch: Rule[];
  destination: "trash" | "permanent";
  /** Read when needed: a re-analysis that lands meanwhile replaces it. */
  scanId: () => number | null;
  skips: (ids: string[]) => JunkSkip[];
  /** Called once the paths, links and worktrees ran, with what left the disk. */
  forget: (gone: Set<string>) => void;
}

export interface SwallowOutcome {
  freed: number;
  /** The part of `freed` that went to the trash and still takes disk space. */
  trashed: number;
  /** Paths went to the trash through `delete_paths`, so `restore_last` can bring them back. */
  undoable: boolean;
  /** Something else left too (caches, links, worktrees), which the undo does not bring back. */
  partialUndo: boolean;
  failed: number;
  reason?: string;
  report: Report;
  notice: string;
}

/**
 * One swallow for the whole Órbita: map marks go through `delete_paths` (and its guard), caches
 * through `junk_clean` by ID. The destination picked in the dialog travels to both.
 */
export async function runSwallow(input: SwallowInput, remover: Remover): Promise<SwallowOutcome> {
  const { plan, marked, queued, batch, destination } = input;
  const ids = batch.map((r) => r.id);
  const permanent = destination === "permanent";
  if (ids.length && input.scanId() === null) throw new Error("Analise novamente antes de limpar.");
  let freed = 0;
  let failed = 0;
  let skipped = 0;
  let removed = 0;
  const filesOf = new Map<string, number | undefined>();
  for (const m of marked.values()) filesOf.set(m.path, m.files);
  for (const q of queued.values()) filesOf.set(q.path, q.files);
  let reason: string | undefined;
  let undoable = false;
  // Worktrees always go to the trash, whatever the dialog says.
  let alwaysTrashed = 0;
  const gone = new Set<string>();
  const tally = (r: { freed: number; failed: { error: string }[] }, done: string[], trashOnly = false) => {
    for (const p of done) gone.add(p);
    freed += r.freed;
    if (trashOnly) alwaysTrashed += r.freed;
    failed += r.failed.length;
    removed += countFiles(done, filesOf);
    reason ??= r.failed[0]?.error;
  };
  // A failing step must not hide what the earlier ones already removed.
  const step = async (run: () => Promise<void>) => {
    try {
      await run();
    } catch (e) {
      failed += 1;
      reason ??= String(e);
    }
  };
  if (plan.paths.length) {
    await step(async () => {
      const r = await remover.deletePaths(plan.paths, permanent);
      tally(r, r.deleted);
      undoable = !permanent && r.deleted.length > 0;
    });
  }
  // Dangling links and worktrees have their own commands and checks. A link is removed directly (its
  // target is already gone); a worktree always uses the trash.
  if (plan.links.length) {
    await step(async () => {
      const r = await remover.deleteBrokenLinks(plan.links);
      tally(r, r.deleted);
    });
  }
  // The level picked in the panel travels with the item: a forced removal is never widened
  // to the whole batch, and a synced one is never widened at all.
  for (const [optIn, paths] of byOptIn(plan.worktrees)) {
    await step(async () => {
      const r = await remover.deleteWorktrees(paths, optIn);
      tally(r, r.removed, true);
    });
  }
  input.forget(gone);
  const scanId = input.scanId();
  if (ids.length && scanId !== null) {
    await step(async () => {
      const r = await remover.junkClean(ids, input.skips(ids), permanent, scanId);
      freed += r.freed;
      failed += r.failed;
      skipped += r.skipped;
      removed += r.removed;
      reason ??= r.reason ?? undefined;
    });
  }
  const picks = [...marked.values(), ...queued.values()].reduce((sum, m) => sum + m.size, 0);
  const report = createReport(batch, destination, freed, skipped, removed, alwaysTrashed, {
    selected: picks,
    failed,
    reason,
  });
  const where =
    permanent && alwaysTrashed
      ? `${formatBytes(freed - alwaysTrashed)} excluídos definitivamente e ${formatBytes(alwaysTrashed)} enviados à Lixeira`
      : permanent && freed > 0
        ? `${formatBytes(freed)} excluídos definitivamente`
        : sentText(freed, removed);
  const notice = failed
    ? `${formatBytes(freed)} processados, ${countOf(failed, "item mantido", "itens mantidos")}${reason ? `: ${reason}` : ""}.`
    : `${where}.`;
  // Only a permanent removal frees space at once; worktrees take the trash either way.
  const trashed = permanent ? alwaysTrashed : freed;
  const partialUndo = undoable && (plan.links.length > 0 || plan.worktrees.length > 0 || ids.length > 0);
  return { freed, trashed, undoable, partialUndo, failed, reason, report, notice };
}
