import type { Worktree, WorktreeOptIn, WorktreeTick } from "./api";

/**
 * Whether the row can be picked. `definitive` only unlocks after the user turns on the damage
 * switch: it is the level that can lose commits that exist nowhere else.
 */
export function canPick(w: Worktree, damage: boolean): boolean {
  if (w.allowance === "synced" || w.allowance === "recoverable") return true;
  return damage && w.allowance === "definitive";
}

/**
 * The least level that covers everything given. Call it per item when removing: one batch grant
 * would let a definitive pick widen the opt-in of every other row (see `byOptIn`).
 */
export function optInFor(chosen: Worktree[]): WorktreeOptIn {
  if (chosen.some((w) => w.allowance === "definitive")) return "definitive";
  if (chosen.some((w) => w.allowance === "recoverable")) return "local";
  return "synced";
}

/** Paths grouped by the opt-in each one was picked with, one removal call per level. */
export function byOptIn(items: { path: string; optIn: WorktreeOptIn }[]): Map<WorktreeOptIn, string[]> {
  const levels = new Map<WorktreeOptIn, string[]>();
  for (const { path, optIn } of items) levels.set(optIn, [...(levels.get(optIn) ?? []), path]);
  return levels;
}

/** Whether a progress tick belongs to the search the panel is showing now. */
export function isCurrentTick(tick: Pick<WorktreeTick, "search">, current: number): boolean {
  return tick.search === current;
}
