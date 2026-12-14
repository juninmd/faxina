import { formatBytes } from "./format";

/**
 * What the black hole says under the total. Bytes sent to the trash still take disk space until the
 * trash is emptied, so they are never called "liberados".
 */
export function holeLabel(freed: number, trashed: number): { headline: string; detail: string } {
  const inTrash = Math.min(Math.max(trashed, 0), freed);
  if (freed > 0 && inTrash === freed) {
    return {
      headline: "enviados à Lixeira",
      detail: "Ainda ocupam o disco até você esvaziar a Lixeira.",
    };
  }
  if (inTrash > 0) {
    return {
      headline: "liberados",
      detail: `${formatBytes(inTrash)} foram para a Lixeira e ainda ocupam o disco até ela ser esvaziada.`,
    };
  }
  return { headline: "liberados", detail: "" };
}
