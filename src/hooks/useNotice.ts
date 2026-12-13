import { useEffect, useState } from "react";

/** How long a notice stays up before it leaves on its own. */
const NOTICE_MS = 6000;

/** The one toast line at the bottom of the window. */
export function useNotice() {
  const [notice, setNotice] = useState("");
  // A notice that stayed up covered the review's action bar until it was dismissed by hand.
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice]);
  return { notice, setNotice };
}
