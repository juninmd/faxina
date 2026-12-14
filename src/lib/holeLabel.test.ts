import { describe, expect, test } from "bun:test";
import { holeLabel } from "./holeLabel";

const GB = 1024 ** 3;

describe("holeLabel", () => {
  test("a removal that only went to the trash is never called freed space", () => {
    const l = holeLabel(2 * GB, 2 * GB);
    expect(l.headline).toBe("enviados à Lixeira");
    expect(l.detail).toContain("esvaziar a Lixeira");
  });

  test("a permanent removal frees the space for real", () => {
    expect(holeLabel(2 * GB, 0)).toEqual({ headline: "liberados", detail: "" });
  });

  test("a mixed removal says how much of it still sits in the trash", () => {
    const l = holeLabel(3 * GB, GB);
    expect(l.headline).toBe("liberados");
    expect(l.detail).toContain("1");
    expect(l.detail).toContain("Lixeira");
  });

  test("nothing removed claims nothing about the trash", () => {
    expect(holeLabel(0, 0)).toEqual({ headline: "liberados", detail: "" });
    // A report larger than what was removed must not claim more than that went to the trash.
    expect(holeLabel(GB, 5 * GB).headline).toBe("enviados à Lixeira");
  });
});
