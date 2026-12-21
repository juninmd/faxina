import type { Kind, WorktreeOptIn } from "./api";
import { kindColor } from "./kinds";
import { isChildOf } from "./marks";

/** How an item leaves the disk: each route keeps its own backend command and checks. */
export type OrbitRoute = "path" | "link" | "worktree";

/** Something a panel (Grandes, Duplicatas, Vazios, Repositórios) put in the Órbita. */
export interface OrbitItem {
  /** The path on disk; also the key, so the same file is never queued twice. */
  path: string;
  name: string;
  size: number;
  color: string;
  route: OrbitRoute;
  /** The panel it came from, shown as the group title in the tray. */
  source: string;
  /** Files under the path; undefined when the source does not know it (counted as one). */
  files?: number;
  /** Worktree route only: how far the removal may override git's verdict. */
  optIn?: WorktreeOptIn;
}

/** A plain file of a list, removed through `delete_paths`. */
export function fileItem(f: { path: string; name: string; size: number; kind: Kind }, source: string): OrbitItem {
  return { path: f.path, name: f.name, size: f.size, color: kindColor(f.kind), route: "path", source };
}

export interface OrbitPlan {
  /** Through `delete_paths` (guard + duplicate-group checks), honoring the chosen destination. */
  paths: string[];
  /** Through `delete_broken_links` (`guard::check_dangling_link`). */
  links: string[];
  /**
   * Through `delete_worktrees`, which re-checks git and always uses the trash. The level travels
   * with the path, so a forced removal keeps the opt-in the user granted in the panel.
   */
  worktrees: { path: string; optIn: WorktreeOptIn }[];
}

/** Splits what waits in the Órbita by the command that is allowed to remove it. */
export function planOrbit(marks: Iterable<string>, items: Iterable<OrbitItem>): OrbitPlan {
  const queued = [...items];
  // A link or worktree must reach only its own command: delete_paths would trash it unchecked.
  const elsewhere = new Set(queued.filter((it) => it.route !== "path").map((it) => it.path));
  const paths = new Set([...marks].filter((p) => !elsewhere.has(p)));
  const links: string[] = [];
  const worktrees: OrbitPlan["worktrees"] = [];
  for (const it of queued) {
    if (it.route === "link") links.push(it.path);
    else if (it.route === "worktree") worktrees.push({ path: it.path, optIn: it.optIn ?? "synced" });
    else paths.add(it.path);
  }
  return { paths: [...paths], links, worktrees };
}

/**
 * Queued items that add bytes on top of the marks: a path equal to or inside a marked one is
 * freed with that mark (nested paths free 0 in the backend), so it must not be summed twice.
 */
export function queuedOutsideMarks(items: Iterable<OrbitItem>, marked: Iterable<string>): OrbitItem[] {
  const marks = [...marked];
  return [...items].filter((it) => !marks.some((m) => it.path === m || isChildOf(it.path, m)));
}

/**
 * Files behind the paths the backend actually deleted. Only what was removed counts, so a failed
 * path adds nothing; an item with no known count is one file.
 */
export function countFiles(deleted: Iterable<string>, filesByPath: ReadonlyMap<string, number | undefined>): number {
  let total = 0;
  for (const p of deleted) total += filesByPath.get(p) ?? 1;
  return total;
}

/** Groups items by source in first-seen order, for the tray. */
export function groupBySource(items: Iterable<OrbitItem>): [string, OrbitItem[]][] {
  const groups = new Map<string, OrbitItem[]>();
  for (const it of items) {
    const list = groups.get(it.source);
    if (list) list.push(it);
    else groups.set(it.source, [it]);
  }
  return [...groups];
}
