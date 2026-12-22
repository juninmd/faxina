import { useCallback, useEffect, useState } from "react";

/** How long a notice stays up before it leaves on its own. */
const NOTICE_MS = 6000;
/** A notice with an action (Desfazer) stays longer: the user has to read it and decide. */
const ACTION_MS = 15000;

export interface NoticeAction {
  label: string;
  run: () => void;
}

export type NoticeTone = "ok" | "error";

/**
 * The one toast line at the bottom of the window, with at most one action button. `paused` holds the
 * countdown while something covers the toast, so "Desfazer" keeps its full time on screen.
 */
export function useNotice(paused = false) {
  const [notice, setText] = useState("");
  const [action, setAction] = useState<NoticeAction | null>(null);
  const [tone, setTone] = useState<NoticeTone>("ok");
  const setNotice = useCallback((text: string, next: NoticeAction | null = null, nextTone: NoticeTone = "ok") => {
    setText(text);
    setAction(next);
    setTone(nextTone);
  }, []);
  // A notice that stayed up covered the review's action bar until it was dismissed by hand.
  useEffect(() => {
    if (!notice || paused) return;
    const t = setTimeout(() => setNotice(""), action ? ACTION_MS : NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice, action, paused, setNotice]);
  return { notice, action, tone, setNotice };
}
