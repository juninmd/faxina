import { useCallback, useEffect, useState } from "react";

/** How long a notice stays up before it leaves on its own. */
const NOTICE_MS = 6000;
/** A notice with an action (Desfazer) stays longer: the user has to read it and decide. */
const ACTION_MS = 15000;

export interface NoticeAction {
  label: string;
  run: () => void;
}

/** The one toast line at the bottom of the window, with at most one action button. */
export function useNotice() {
  const [notice, setText] = useState("");
  const [action, setAction] = useState<NoticeAction | null>(null);
  const setNotice = useCallback((text: string, next: NoticeAction | null = null) => {
    setText(text);
    setAction(next);
  }, []);
  // A notice that stayed up covered the review's action bar until it was dismissed by hand.
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), action ? ACTION_MS : NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice, action, setNotice]);
  return { notice, action, setNotice };
}
