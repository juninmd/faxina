/**
 * The picks after clicking `path`. With Shift, `range` carries the rows on screen in order and every
 * row from the last clicked one (`anchor`) to this one takes the state this click gives `path`, like
 * a file manager does. A range whose anchor left the list falls back to the single row.
 */
export function togglePick(
  picked: ReadonlySet<string>,
  path: string,
  anchor: string | null = null,
  range: readonly string[] = [],
): Set<string> {
  const next = new Set(picked);
  const on = !picked.has(path);
  const from = anchor === null ? -1 : range.indexOf(anchor);
  const to = range.indexOf(path);
  const rows = from < 0 || to < 0 ? [path] : range.slice(Math.min(from, to), Math.max(from, to) + 1);
  for (const row of rows) on ? next.add(row) : next.delete(row);
  return next;
}
