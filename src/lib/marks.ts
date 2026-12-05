import type { Kind } from "./api";

export interface Mark {
  path: string;
  name: string;
  size: number;
  kind: Kind;
  /** Files under the path; undefined when the source does not know it (counted as one). */
  files?: number;
}

export type Marks = ReadonlyMap<string, Mark>;

export function isChildOf(child: string, parent: string): boolean {
  // A root such as "C:\" or "/" already ends in a separator; strip it so the prefix is not doubled.
  const base = parent.replace(/[\\/]+$/, "");
  return child.startsWith(`${base}\\`) || child.startsWith(`${base}/`);
}

/**
 * Toggles a mark without double-counting nested paths: marking a parent drops its marked
 * descendants, and marking a child of an already marked parent is a no-op.
 */
export function toggleMarkMap(prev: Marks, m: Mark): Map<string, Mark> {
  const next = new Map(prev);
  if (next.has(m.path)) {
    next.delete(m.path);
    return next;
  }
  for (const p of next.keys()) {
    if (isChildOf(m.path, p)) return next;
  }
  for (const p of next.keys()) {
    if (isChildOf(p, m.path)) next.delete(p);
  }
  next.set(m.path, { path: m.path, name: m.name, size: m.size, kind: m.kind, files: m.files });
  return next;
}
