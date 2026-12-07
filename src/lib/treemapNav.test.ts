import { describe, expect, test } from "bun:test";
import { hierarchy, partition } from "d3-hierarchy";
import { nextTile, ringBand, ringPoint } from "./treemapNav";
import type { ViewNode } from "./api";
import { nextTile, reresolveSelection, ringPoint } from "./treemapNav";

// Two columns: top-left, top-right, bottom-left.
const grid = [
  { x: 10, y: 10 },
  { x: 90, y: 10 },
  { x: 10, y: 90 },
];

describe("nextTile", () => {
  test("moves to the nearest tile in the arrow's direction", () => {
    expect(nextTile(grid, 0, "ArrowRight")).toBe(1);
    expect(nextTile(grid, 0, "ArrowDown")).toBe(2);
    expect(nextTile(grid, 1, "ArrowLeft")).toBe(0);
    expect(nextTile(grid, 2, "ArrowUp")).toBe(0);
  });

  test("returns null at an edge, so focus stays put", () => {
    expect(nextTile(grid, 0, "ArrowLeft")).toBeNull();
    expect(nextTile(grid, 0, "ArrowUp")).toBeNull();
  });

  test("ignores keys that are not arrows", () => {
    expect(nextTile(grid, 0, "Tab")).toBeNull();
    expect(nextTile(grid, 0, "Enter")).toBeNull();
  });

  test("prefers a tile on the same row over a nearer one off the axis", () => {
    const row = [
      { x: 0, y: 0 },
      { x: 100, y: 80 },
      { x: 200, y: 0 },
    ];
    expect(nextTile(row, 0, "ArrowRight")).toBe(2);
  });

  test("a missing current tile yields null instead of throwing", () => {
    expect(nextTile([], 0, "ArrowRight")).toBeNull();
  });
});

describe("ringPoint", () => {
  test("angle 0 is straight up and angles grow clockwise", () => {
    const top = ringPoint(0, 100);
    expect(top.x).toBeCloseTo(0);
    expect(top.y).toBeCloseTo(-100);
    const right = ringPoint(Math.PI / 2, 100);
    expect(right.x).toBeCloseTo(100);
    expect(right.y).toBeCloseTo(0);
  });
});

describe("ringBand", () => {
  test("each depth owns one ring, counted from the centre disc", () => {
    expect(ringBand(1, 10)).toEqual([10, 20]);
    expect(ringBand(3, 10)).toEqual([30, 40]);
  });

  test("ignores d3 partition y, which is scaled by tree height", () => {
    // A folder holding only files: height 1, so d3 divides the 6 rings by 2.
    type Node = { size: number; children?: Node[] };
    const root: Node = { size: 3, children: [{ size: 1 }, { size: 2 }] };
    const h = hierarchy<Node>(root, (d) => d.children).sum((d) => (d.children ? 0 : d.size));
    const arcs = partition<Node>()
      .size([Math.PI * 2, 6])(h)
      .descendants();
    const depth1 = arcs.find((d) => d.depth === 1);
    expect(depth1?.y0).toBe(3); // the old radius source: 3 rings out, past the centre disc
    expect(ringBand(depth1?.depth ?? 0, 1)).toEqual([1, 2]); // one ring, right beside it
function node(path: string, children: ViewNode[] = [], size = 1): ViewNode {
  return {
    name: path.split("/").pop() ?? path,
    path,
    size,
    files: 1,
    modified: 0,
    kind: "other",
    isDir: children.length > 0,
    grouped: false,
    reclaimable: false,
    children,
  };
}

describe("reresolveSelection", () => {
  test("keeps the selection on the fresh node when the path still exists after a refresh", () => {
    const stale = node("/r/a", [], 10);
    const view = node("/r", [node("/r/a", [], 4)]);
    const picked = reresolveSelection(view, stale);
    expect(picked).toBe(view.children[0] ?? null);
    expect(picked?.size).toBe(4);
  });

  test("finds a selected descendant deeper than the top level", () => {
    const deep = node("/r/a/b");
    const view = node("/r", [node("/r/a", [deep])]);
    expect(reresolveSelection(view, node("/r/a/b"))).toBe(deep);
  });

  test("drops the selection once its path is gone, so a deleted item cannot be marked again", () => {
    const view = node("/r", [node("/r/keep")]);
    expect(reresolveSelection(view, node("/r/deleted"))).toBeNull();
  });

  test("the focused folder itself is not a selectable child", () => {
    const view = node("/r", [node("/r/a")]);
    expect(reresolveSelection(view, node("/r"))).toBeNull();
  });

  test("no selection stays no selection", () => {
    expect(reresolveSelection(node("/r", [node("/r/a")]), null)).toBeNull();
  });
});
