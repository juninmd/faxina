import { describe, expect, test } from "bun:test";
import { needsResize } from "./canvasSize";

describe("needsResize", () => {
  // A canvas whose CSS box grew only in height kept its old bitmap height; the drawing stretched.
  test("height-only resize requests a bitmap resize", () => {
    expect(needsResize({ width: 300, height: 200 }, 300, 260, 1)).toBe(true);
  });

  test("width-only resize requests a bitmap resize", () => {
    expect(needsResize({ width: 300, height: 200 }, 320, 200, 1)).toBe(true);
  });

  test("matching bitmap is left alone", () => {
    expect(needsResize({ width: 600, height: 400 }, 300, 200, 2)).toBe(false);
  });

  test("dpr change alone requests a resize", () => {
    expect(needsResize({ width: 300, height: 200 }, 300, 200, 2)).toBe(true);
  });
});
