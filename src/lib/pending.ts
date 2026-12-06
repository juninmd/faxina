import type { Rule } from "../domain";

/** Picks left after a removal: a row the disk refused (locked, in use) stays picked for a retry. */
export function withoutGone(picked: ReadonlySet<string>, gone: Iterable<string>): Set<string> {
  const removed = new Set(gone);
  return new Set([...picked].filter((p) => !removed.has(p)));
}

/** Picks that are still listed after a reload; rows that left the list drop out. */
export function onlyListed(picked: ReadonlySet<string>, listed: Iterable<string>): Set<string> {
  const still = new Set(listed);
  return new Set([...picked].filter((p) => still.has(p)));
}

/**
 * The cache selection after the re-scan that follows a cleanup: what is still there (a locked file
 * kept it back) stays picked, instead of the whole choice being reset to the recommended set.
 */
export function pendingSelection(previous: readonly string[], rules: readonly Rule[]): string[] {
  const left = new Set(rules.filter((r) => r.size > 0 && !r.blocked).map((r) => r.id));
  return previous.filter((id) => left.has(id));
}
