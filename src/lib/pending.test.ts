import { describe, expect, test } from "bun:test";
import type { Rule } from "../domain";
import { onlyListed, pendingSelection, withoutGone } from "./pending";

const rule = (id: string, size: number, blocked = false) => ({ id, size, blocked }) as Rule;

describe("withoutGone", () => {
  test("a locked file that failed stays picked while the removed ones leave", () => {
    const picked = new Set(["/a.bin", "/locked.bin", "/c.bin"]);
    expect([...withoutGone(picked, ["/a.bin", "/c.bin"])]).toEqual(["/locked.bin"]);
  });

  test("nothing removed keeps the whole selection", () => {
    expect([...withoutGone(new Set(["/a", "/b"]), [])]).toEqual(["/a", "/b"]);
  });
});

describe("onlyListed", () => {
  test("a reload keeps the picks that are still listed", () => {
    expect([...onlyListed(new Set(["/a", "/b"]), ["/b", "/z"])]).toEqual(["/b"]);
  });
});

describe("pendingSelection", () => {
  test("caches a locked file kept back stay picked; emptied ones drop out", () => {
    const rules = [rule("temp", 4096), rule("thumbs", 0), rule("opt-in-models", 10)];
    expect(pendingSelection(["temp", "thumbs", "opt-in-models"], rules)).toEqual(["temp", "opt-in-models"]);
  });

  test("never adds a cache the user had not picked", () => {
    expect(pendingSelection(["temp"], [rule("temp", 1), rule("other", 99)])).toEqual(["temp"]);
  });

  test("a cache now blocked or gone from the scan drops out", () => {
    expect(pendingSelection(["browser", "gone"], [rule("browser", 50, true)])).toEqual([]);
  });
});
