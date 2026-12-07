import type { DiskInfo, Suggestion, ViewNode } from "./api";

export interface ChangeReader {
  getView(path: string, depth: number): Promise<ViewNode>;
  suggestions(): Promise<Suggestion[]>;
  diskInfo(path: string): Promise<DiskInfo | null>;
}

export interface AfterChange {
  view: ViewNode;
  total: number;
  suggestions: Suggestion[];
  disk: DiskInfo | null;
}

export type Refresh = { ok: true; data: AfterChange } | { ok: false; error: string };

/** Re-reads the tree after a deletion; the focused folder may be gone, so fall back to root. Never rejects: callers do not catch. */
export async function readAfterChange(
  api: ChangeReader,
  root: string,
  current: string,
  depth: number,
): Promise<Refresh> {
  try {
    const view = await api.getView(current, depth).catch(() => api.getView(root, depth));
    const [rootView, suggestions, disk] = await Promise.all([
      api.getView(root, 0),
      api.suggestions(),
      api.diskInfo(root),
    ]);
    return { ok: true, data: { view, total: rootView.size, suggestions, disk } };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}
