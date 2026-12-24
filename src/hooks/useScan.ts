import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type DiskInfo, type Suggestion, type ViewNode } from "../lib/api";
import { parentOf } from "../lib/format";
import { readAfterChange } from "../lib/refresh";
import { isScanCancelled, SCAN_BUSY } from "../lib/scanCancel";

export interface ScanTick {
  files: number;
  bytes: number;
}

export function useScan() {
  const [root, setRoot] = useState("");
  const [total, setTotal] = useState(0);
  // The view goes with the depth it was read at, so one read before a depth change is known to be old.
  const [shown, setShown] = useState<{ view: ViewNode; depth: number } | null>(null);
  const view = shown?.view ?? null;
  const [depth, setDepth] = useState(4);
  const [progress, setProgress] = useState<ScanTick | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [disk, setDisk] = useState<DiskInfo | null>(null);
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [scanning, setScanning] = useState("");
  // Each scan or folder open takes a ticket; only the latest one may write the view.
  const latest = useRef(0);
  // Scans alone: a folder opened meanwhile must not leave the progress overlay up forever.
  const latestScan = useRef(0);
  // The backend runs one scan at a time; a second start must not take over the first's progress.
  const running = useRef(false);

  useEffect(() => {
    const un = listen<ScanTick>("scan-progress", (e) => setProgress((p) => (p ? e.payload : p)));
    return () => {
      un.then((f) => f());
    };
  }, []);

  const scan = useCallback(
    async (path: string) => {
      if (running.current) {
        setError(SCAN_BUSY);
        return;
      }
      running.current = true;
      setError("");
      setProgress({ files: 0, bytes: 0 });
      setScanning(path);
      const t0 = performance.now();
      const mine = ++latest.current;
      const mineScan = ++latestScan.current;
      try {
        const v = await api.startScan(path, depth);
        if (mine !== latest.current) return;
        // A refused second start may have left its message meanwhile.
        setError("");
        setElapsed((performance.now() - t0) / 1000);
        setRoot(path);
        setTotal(v.size);
        setShown({ view: v, depth });
        // Independent reads: awaiting them one after the other kept the result screen waiting.
        const [sug, info] = await Promise.all([api.suggestions(), api.diskInfo(path)]);
        if (mine !== latest.current) return;
        setSuggestions(sug);
        setDisk(info);
      } catch (e) {
        if (mine === latest.current && !isScanCancelled(e)) setError(String(e));
      } finally {
        running.current = false;
        // A start refused meanwhile is moot now that this scan is over.
        setError((e) => (e === SCAN_BUSY ? "" : e));
        if (mineScan === latestScan.current) setProgress(null);
      }
    },
    [depth],
  );

  const open = useCallback(
    async (path: string) => {
      const mine = ++latest.current;
      try {
        const v = await api.getView(path, depth);
        if (mine === latest.current) {
          // A folder that opened fine clears the error left by an earlier failed open.
          setError("");
          setShown({ view: v, depth });
        }
      } catch (e) {
        if (mine === latest.current) setError(String(e));
      }
    },
    [depth],
  );

  const up = useCallback(() => {
    if (!view) return;
    const parent = parentOf(view.path, root);
    if (parent) open(parent);
  }, [view, root, open]);

  /** Re-reads the tree after a deletion. Never rejects: callers fire it without catching. */
  const refresh = useCallback(async () => {
    if (!root) return;
    // No ticket of its own: a scan or open started meanwhile wins, and this result is dropped.
    const mine = latest.current;
    const r = await readAfterChange(api, root, view?.path ?? root, depth);
    if (mine !== latest.current) return;
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setShown({ view: r.data.view, depth });
    setTotal(r.data.total);
    setSuggestions(r.data.suggestions);
    setDisk(r.data.disk);
  }, [root, view, depth]);

  // Lays the shown folder out again when it was read at another depth. It takes no ticket, so it never drops a
  // scan or an open; the cleanup drops this read as soon as another view, or another depth, takes over.
  useEffect(() => {
    if (!shown || shown.depth === depth) return;
    let stale = false;
    api.getView(shown.view.path, depth).then(
      (v) => stale || setShown({ view: v, depth }),
      (e) => stale || setError(String(e)),
    );
    return () => {
      stale = true;
    };
  }, [shown, depth]);

  /** Back to the start screen to pick another disk or folder; the last root stays for Duplicatas. */
  const reset = useCallback(() => {
    setShown(null);
    setError("");
  }, []);

  return {
    root,
    scanning,
    total,
    view,
    depth,
    setDepth,
    progress,
    suggestions,
    disk,
    error,
    elapsed,
    scan,
    open,
    up,
    refresh,
    reset,
  };
}
