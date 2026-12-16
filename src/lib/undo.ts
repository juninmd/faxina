import type { RestoreReport } from "./api";
import { countOf } from "./format";

/** The notice after "Desfazer": what came back, and why anything did not. */
export function undoNotice(r: RestoreReport): string {
  const back = countOf(r.restored.length, "item voltou", "itens voltaram");
  if (!r.failed.length) return `${back} ao lugar de origem.`;
  const kept = countOf(r.failed.length, "ficou", "ficaram");
  const why = r.failed[0].error;
  return r.restored.length ? `${back} ao lugar; ${kept} na Lixeira: ${why}.` : `Nada voltou: ${why}.`;
}
