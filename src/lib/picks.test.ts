import { describe, expect, test } from "bun:test";
import { togglePick } from "./picks";

const rows = ["a", "b", "c", "d", "e"];
const pick = (...p: string[]) => new Set(p);

describe("togglePick", () => {
  test("a plain click changes only its own row and never the set it was given", () => {
    const before = pick("a");
    expect(togglePick(before, "c")).toEqual(pick("a", "c"));
    expect(togglePick(before, "a")).toEqual(pick());
    expect(before).toEqual(pick("a"));
  });

  test("Shift takes every row between the last click and this one, in either direction", () => {
    expect(togglePick(pick("b"), "d", "b", rows)).toEqual(pick("b", "c", "d"));
    expect(togglePick(pick("d"), "b", "d", rows)).toEqual(pick("b", "c", "d"));
  });

  test("Shift on a ticked row clears the range and keeps what is outside it", () => {
    expect(togglePick(pick("a", "b", "c", "d"), "d", "b", rows)).toEqual(pick("a"));
  });

  test("a range never reaches rows that are not listed: a hidden file must not be picked for removal", () => {
    expect(togglePick(pick(), "d", "gone", rows)).toEqual(pick("d"));
    expect(togglePick(pick("a"), "c", "a", ["a", "c"])).toEqual(pick("a", "c"));
  });
});
