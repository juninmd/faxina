import { nextCleanup, type Report, type Settings } from "../domain";
import { formatBytes } from "./format";

/** Where the last sent routine notification is remembered, so each due date notifies once. */
export const NOTIFIED_KEY = "faxina-routine-notified-v1";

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
  loading: boolean;
}): AlertStep {
  const { settings, history, now, notified, refreshedFor, loading } = input;
  if (!settings.background) return { kind: "idle" };
  const next = nextCleanup(settings, history);
  if (next === null || now.getTime() < next.getTime()) return { kind: "idle" };
  const due = next.toISOString();
  if (notified === due) return { kind: "idle" };
  if (refreshedFor !== due) return { kind: "refresh", due };
  return loading ? { kind: "idle" } : { kind: "notify", due };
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
