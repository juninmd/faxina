import { nextCleanup, type Report, type Settings } from "../domain";
import { formatBytes } from "./format";

/** localStorage item holding the last notified due date, so each due date notifies once. */
export const NOTIFIED_ITEM = "faxina-routine-notified-v1";

export type AlertStep =
  | { kind: "idle" }
  /** Due, and the cache sizes on hand predate it: measure again before telling a number. */
  | { kind: "refresh"; due: string }
  | { kind: "notify"; due: string };

/**
 * What the background reminder should do now. It never deletes: at most it re-runs the read-only
 * cache analysis and then notifies, once per due date.
 */
export function alertStep(input: {
  settings: Settings;
  history: Report[];
  now: Date;
  notified: string | null;
  refreshedFor: string | null;
  /** An analysis is running (the one at startup included): never start a second one. */
  loading: boolean;
  /** When the last cache analysis finished; null before the first one. */
  measuredAt: Date | null;
}): AlertStep {
  const { settings, history, now, notified, refreshedFor, loading, measuredAt } = input;
  if (!settings.background) return { kind: "idle" };
  const next = nextCleanup(settings, history);
  if (next === null || now.getTime() < next.getTime()) return { kind: "idle" };
  const due = next.toISOString();
  if (notified === due || loading || measuredAt === null) return { kind: "idle" };
  // Sizes measured after the due time are current: a startup analysis needs no second run.
  if (measuredAt.getTime() >= next.getTime()) return { kind: "notify", due };
  return refreshedFor === due ? { kind: "idle" } : { kind: "refresh", due };
}

export function alertText(reclaimable: number): { title: string; body: string } {
  return {
    title: "Faxina: hora da limpeza",
    body:
      reclaimable > 0
        ? `Encontrei cerca de ${formatBytes(reclaimable)} em caches para revisar. Nada foi apagado.`
        : "Sua rotina de limpeza está na hora. Abra o Faxina para revisar.",
  };
}
