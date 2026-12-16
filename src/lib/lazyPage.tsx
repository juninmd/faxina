import { type ComponentType, lazy, useState } from "react";

export type LazyPage<P extends object> = ComponentType<P> & {
  /** Fetches the page's chunk; the next mount then renders without suspending. */
  preload: () => Promise<unknown>;
};

/**
 * A page that ships in its own chunk, so the first screen parses only what it shows. Once the chunk
 * is in (`preload` on idle, or the first visit), later mounts render the component directly instead
 * of suspending for a frame. Each mount keeps the type it started with, so a preload finishing while
 * the page is open never remounts it.
 */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>): LazyPage<P> {
  let loaded: ComponentType<P> | undefined;
  let pending: Promise<ComponentType<P>> | undefined;
  const preload = () => {
    pending ??= load().then((c) => {
      loaded = c;
      return c;
    });
    return pending;
  };
  const Suspending = lazy(async () => ({ default: await preload() }));
  function Page(props: P) {
    const [Component] = useState<ComponentType<P>>(() => loaded ?? (Suspending as unknown as ComponentType<P>));
    return <Component {...props} />;
  }
  return Object.assign(Page, { preload });
}

/** Runs `work` once the window is idle (or soon after, where idle callbacks are missing). */
export function whenIdle(work: () => void): () => void {
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (w.requestIdleCallback && w.cancelIdleCallback) {
    const id = w.requestIdleCallback(work, { timeout: 2000 });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(work, 300);
  return () => window.clearTimeout(id);
}
