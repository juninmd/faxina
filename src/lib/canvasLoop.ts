import { watchOnScreen } from "./onScreen";

/**
 * Runs `draw` once per frame while it returns true (still animating), the canvas is on screen and
 * the window is visible. `wake` asks for a frame now; `stop` ends the loop for good.
 */
export function canvasLoop(el: Element, draw: (t: number) => boolean): { wake: () => void; stop: () => void } {
  let raf = 0;
  let onScreen = true;
  const frame = (t: number) => {
    if (draw(t) && onScreen && !document.hidden) raf = requestAnimationFrame(frame);
  };
  const wake = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  };
  wake();
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("resize", wake);
  const unwatch = watchOnScreen(el, (visible) => {
    onScreen = visible;
    if (visible) wake();
  });
  return {
    wake,
    stop: () => {
      unwatch();
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("resize", wake);
    },
  };
}
