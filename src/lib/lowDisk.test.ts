import { describe, expect, test } from "bun:test";
import type { DiskInfo } from "./api";
import { lowDiskStep, lowDiskText, REARM_MARGIN } from "./lowDisk";

const GB = 1024 ** 3;
const disk = (mount: string, freePct: number, extra: Partial<DiskInfo> = {}): DiskInfo => ({
  mount,
  total: 100 * GB,
  free: freePct * GB,
  readOnly: false,
  ...extra,
});

describe("lowDiskStep", () => {
  test("warns once when a disk crosses below the limit", () => {
    const first = lowDiskStep([disk("C:\\", 8)], 10, []);
    expect(first.notify.map((d) => d.mount)).toEqual(["C:\\"]);
    // The next tick, still low: quiet.
    const second = lowDiskStep([disk("C:\\", 7)], 10, first.alerted);
    expect(second.notify).toEqual([]);
    expect(second.alerted).toEqual(["C:\\"]);
  });

  test("a disk hovering at the limit does not warn again until it really recovers", () => {
    const warned = ["C:\\"];
    expect(lowDiskStep([disk("C:\\", 11)], 10, warned).alerted).toEqual(warned);
    const recovered = lowDiskStep([disk("C:\\", 10 + REARM_MARGIN)], 10, warned);
    expect(recovered.alerted).toEqual([]);
    expect(lowDiskStep([disk("C:\\", 9)], 10, recovered.alerted).notify).toHaveLength(1);
  });

  test("read-only and tiny boot partitions are always full and never warn", () => {
    const snap = disk("/snap/core/1", 0, { readOnly: true });
    const efi = disk("/boot/efi", 1, { total: 0.5 * GB, free: 0.005 * GB });
    expect(lowDiskStep([snap, efi], 10, []).notify).toEqual([]);
  });

  test("limit 0 turns the warning off and forgets earlier warnings", () => {
    expect(lowDiskStep([disk("C:\\", 1)], 0, ["C:\\"])).toEqual({ notify: [], alerted: [] });
  });
});

describe("lowDiskText", () => {
  test("says what is left and that nothing was removed", () => {
    const { body } = lowDiskText(disk("C:\\", 4), 12 * GB);
    expect(body).toContain("(4%) em C:\\");
    expect(body).toContain("Nada foi apagado.");
  });
});
