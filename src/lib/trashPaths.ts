import type { SwallowResult } from "../components/types";
import { api, type DeleteReport } from "./api";

/** What the black hole shows for a removal that only used the trash: the space comes back once it is emptied. */
export function trashedResult(freed: number, failed: DeleteReport["failed"]): SwallowResult {
  return { freed, trashed: freed, failed: failed.length, reason: failed[0]?.error };
}

/** Sends paths to the trash. The panels never delete for good: that choice lives in the Órbita's dialog. */
export async function trashPaths(paths: string[]): Promise<{ report: DeleteReport; result: SwallowResult }> {
  const report = await api.deletePaths(paths, false);
  return { report, result: trashedResult(report.freed, report.failed) };
}
