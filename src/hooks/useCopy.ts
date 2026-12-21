import { useEffect, useRef, useState } from "react";

/** Copies text and says for a moment how it went. `of(key)` answers only for the item last copied. */
export function useCopy(ms = 2000) {
  const [last, setLast] = useState<{ key: string; ok: boolean } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async (text: string, key = "") => {
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      ok = false;
    }
    setLast({ key, ok });
    // One timer at a time, so a quick second click is not reset by the first.
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLast(null), ms);
  };
  const of = (key = ""): "ok" | "error" | null => (last?.key === key ? (last.ok ? "ok" : "error") : null);
  return { copy, of };
}
