/** True when the canvas bitmap no longer matches its CSS box at this device pixel ratio. */
export function needsResize(
  bitmap: { width: number; height: number },
  cssW: number,
  cssH: number,
  dpr: number,
): boolean {
  return bitmap.width !== Math.round(cssW * dpr) || bitmap.height !== Math.round(cssH * dpr);
}
