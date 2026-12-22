import type { ViewNode } from "./api";

export interface Point {
  x: number;
  y: number;
}

/**
 * Index of the tile an arrow key moves focus to, or null when nothing lies that way.
 * The nearest tile along the arrow's axis wins; drifting off that axis costs more.
 */
export function nextTile(points: Point[], current: number, key: string): number | null {
  const from = points[current];
  if (!from) return null;
  let best: number | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  points.forEach((p, i) => {
    if (i === current) return;
    const dx = p.x - from.x;
    const dy = p.y - from.y;
    let along: number;
    let across: number;
    if (key === "ArrowLeft") [along, across] = [-dx, dy];
    else if (key === "ArrowRight") [along, across] = [dx, dy];
    else if (key === "ArrowUp") [along, across] = [-dy, dx];
    else if (key === "ArrowDown") [along, across] = [dy, dx];
    else return;
    if (along <= 0) return;
    const score = along + 2 * Math.abs(across);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

/** Point on a ring: angle 0 is 12 o'clock and grows clockwise, the same convention as the sunburst arcs. */
export function ringPoint(angle: number, radius: number): Point {
  return { x: radius * Math.sin(angle), y: -radius * Math.cos(angle) };
}

/**
 * Inner and outer radius of a ring, counted from the centre disc. Depth, not d3 partition y:
 * partition scales y by the tree height, so a shallow folder would shift its rings.
 */
export function ringBand(depth: number, ring: number): [number, number] {
  return [depth * ring, (depth + 1) * ring];
}

/**
 * The node in `view` that the selection still points at, or null once it is gone.
 * A refresh rebuilds every node, so the selection is matched by path and the fresh node is returned.
 */
export function reresolveSelection(view: ViewNode, selected: ViewNode | null): ViewNode | null {
  if (!selected) return null;
  const stack = [...view.children];
  while (stack.length) {
    const n = stack.pop() as ViewNode;
    if (n.path === selected.path) return n;
    stack.push(...n.children);
  }
  return null;
}

/** Space a directory keeps for itself: its size minus the children we were sent. */
export function ownValue(n: ViewNode): number {
  if (!n.children.length) return n.size;
  return Math.max(0, n.size - n.children.reduce((s, c) => s + c.size, 0));
}
