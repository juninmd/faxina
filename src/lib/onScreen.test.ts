import { afterEach, describe, expect, test } from "bun:test";
import { watchOnScreen } from "./onScreen";

type Callback = (entries: { isIntersecting: boolean }[]) => void;
const original = globalThis.IntersectionObserver;

afterEach(() => {
  globalThis.IntersectionObserver = original;
});

describe("watchOnScreen", () => {
  test("reports the latest visibility and stops reporting once cleaned up", () => {
    let fire: Callback = () => {};
    let disconnected = false;
    globalThis.IntersectionObserver = class {
      constructor(cb: Callback) {
        fire = cb;
      }
      observe() {}
      disconnect() {
        disconnected = true;
      }
    } as unknown as typeof IntersectionObserver;
    const seen: boolean[] = [];
    const stop = watchOnScreen({} as Element, (v) => seen.push(v));
    // A batch can hold several changes; only the newest one says where the element is now.
    fire([{ isIntersecting: true }, { isIntersecting: false }]);
    fire([{ isIntersecting: true }]);
    stop();
    expect(seen).toEqual([false, true]);
    expect(disconnected).toBe(true);
  });

  test("an environment without the observer keeps the animation running", () => {
    globalThis.IntersectionObserver = undefined as unknown as typeof IntersectionObserver;
    const seen: boolean[] = [];
    watchOnScreen({} as Element, (v) => seen.push(v))();
    expect(seen).toEqual([true]);
  });
});
