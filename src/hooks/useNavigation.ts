import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Page } from "../domain";
import { shouldAnimate } from "../lib/motion";
import { platformName } from "../lib/platform";
import { SPACES, type Space, spaceOf } from "../lib/spaces";

/** Current page, the space switcher and the Ctrl K palette. */
export function useNavigation() {
  const [page, setPageState] = useState<Page>("overview");
  const [palette, setPalette] = useState(false);
  // Each space reopens on the tab the user left it at.
  const lastTab = useRef<Partial<Record<Space, Page>>>({});
  const setPage = useCallback((next: Page) => {
    lastTab.current[spaceOf(next).id] = next;
    const apply = () => flushSync(() => setPageState(next));
    // The stage morphs between pages where the webview supports view transitions; elsewhere it just swaps.
    // Not on Linux: with part of the graphics setups WebKitGTK crashes the whole app inside one.
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (platformName() !== "Linux" && doc.startViewTransition && shouldAnimate()) doc.startViewTransition(apply);
    else apply();
  }, []);
  const goSpace = (s: Space) => {
    const def = SPACES.find((d) => d.id === s) ?? SPACES[0];
    setPage(lastTab.current[s] ?? def.tabs[0].page);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return { page, setPage, goSpace, palette, setPalette };
}
