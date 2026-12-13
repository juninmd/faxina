import { useCallback, useRef, useState } from "react";
import { flyToOrbit } from "../lib/fly";
import { kindColor } from "../lib/kinds";
import { type Mark, toggleMarkMap } from "../lib/marks";
import type { OrbitItem } from "../lib/orbit";

const without = <T>(map: Map<string, T>, path: string) => {
  const next = new Map(map);
  next.delete(path);
  return next;
};

/** What waits in the Órbita besides caches: map marks and items queued from the panels. */
export function useOrbitPicks() {
  const [marked, setMarked] = useState<Map<string, Mark>>(new Map());
  // What the Grandes, Duplicatas, Vazios and Repositórios panels put in the Órbita.
  const [queued, setQueued] = useState<Map<string, OrbitItem>>(new Map());

  const markedRef = useRef(marked);
  markedRef.current = marked;
  const toggleMark = useCallback((m: Mark) => {
    const next = toggleMarkMap(markedRef.current, m);
    if (!markedRef.current.has(m.path) && next.has(m.path)) flyToOrbit(kindColor(m.kind));
    setMarked((prev) => toggleMarkMap(prev, m));
  }, []);
  const unmark = useCallback((path: string) => setMarked((prev) => without(prev, path)), []);
  const clearMarks = () => setMarked(new Map());

  const addToOrbit = (items: OrbitItem[]) => {
    if (!items.length) return;
    flyToOrbit(items[0].color);
    setQueued((prev) => {
      const next = new Map(prev);
      for (const it of items) next.set(it.path, it);
      return next;
    });
  };
  const unqueue = (path: string) => setQueued((prev) => without(prev, path));

  /** Drops every mark and queued item whose path is in `gone`. */
  const forget = (gone: Set<string>) => {
    setMarked((prev) => new Map([...prev].filter(([p]) => !gone.has(p))));
    setQueued((prev) => new Map([...prev].filter(([p]) => !gone.has(p))));
  };
  const clear = () => {
    setMarked(new Map());
    setQueued(new Map());
  };

  return { marked, queued, toggleMark, unmark, clearMarks, addToOrbit, unqueue, forget, clear };
}
