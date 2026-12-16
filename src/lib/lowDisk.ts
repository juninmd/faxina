import type { DiskInfo } from "./api";
import { formatBytes } from "./format";

/** localStorage item holding the mounts already warned about, so each crossing notifies once. */
export const LOW_DISK_ITEM = "faxina-low-disk-v1";
/** Percentage points above the limit a disk must recover before it can warn again. */
export const REARM_MARGIN = 5;
/** Boot and recovery partitions are small and often nearly full: never worth a warning. */
const MIN_TOTAL = 4 * 1024 ** 3;

export const LOW_DISK_LIMITS = [0, 5, 10, 15, 20] as const;

const freePercent = (d: DiskInfo) => (d.free / d.total) * 100;

/**
 * Which disks just crossed below `limit` percent free, and the mounts that stay warned. A warned
 * disk is quiet until it climbs back past the limit plus the margin, so a disk hovering at the
 * limit does not notify on every tick. `limit` 0 turns the warning off.
 */
export function lowDiskStep(
  disks: DiskInfo[],
  limit: number,
  alerted: readonly string[],
): { notify: DiskInfo[]; alerted: string[] } {
  if (limit <= 0) return { notify: [], alerted: [] };
  const watched = disks.filter((d) => !d.readOnly && d.total >= MIN_TOTAL);
  const notify = watched.filter((d) => freePercent(d) < limit && !alerted.includes(d.mount));
  const still = watched.filter((d) => alerted.includes(d.mount) && freePercent(d) < limit + REARM_MARGIN);
  return { notify, alerted: [...still, ...notify].map((d) => d.mount) };
}

export function lowDiskText(d: DiskInfo, reclaimable: number): { title: string; body: string } {
  const left = `Sobram ${formatBytes(d.free)} (${Math.floor(freePercent(d))}%) em ${d.mount}.`;
  return {
    title: "Faxina: disco quase cheio",
    body:
      reclaimable > 0
        ? `${left} Há cerca de ${formatBytes(reclaimable)} em caches para revisar. Nada foi apagado.`
        : `${left} Abra o Faxina para ver o que ocupa o espaço. Nada foi apagado.`,
  };
}
