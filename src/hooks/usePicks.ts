import { useRef, useState } from "react";
import { togglePick } from "../lib/picks";

/** The ticked rows of a panel. `toggle` takes the rows on screen when Shift was held (see `togglePick`). */
export function usePicks() {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const toggle = (path: string, range?: readonly string[]) => {
    // Read now: the updater runs later, when the anchor already points at this row.
    const from = anchor.current;
    anchor.current = path;
    setPicked((p) => togglePick(p, path, from, range));
  };
  return { picked, setPicked, toggle, clear: () => setPicked(new Set()) };
}
