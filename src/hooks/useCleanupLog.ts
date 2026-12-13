import { useEffect, useState } from "react";
import {
  addToTotals,
  type Report,
  readHistory,
  readSettings,
  readTotals,
  recordsCleanup,
  saveHistory,
  saveSettings,
  saveTotals,
} from "../domain";

/** Settings, cleanup history and lifetime totals, persisted to local storage on every change. */
export function useCleanupLog() {
  const [settings, setSettings] = useState(readSettings);
  const [history, setHistory] = useState(readHistory);
  const [totals, setTotals] = useState(() => readTotals(history));
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    const okSettings = saveSettings(settings);
    const okHistory = saveHistory(history);
    const okTotals = saveTotals(totals);
    setStorageError(!okSettings || !okHistory || !okTotals);
  }, [settings, history, totals]);

  const record = (rep: Report) => {
    if (!recordsCleanup(rep)) return;
    setHistory((h) => [rep, ...h].slice(0, 12));
    setTotals((t) => addToTotals(t, rep));
  };

  return { settings, setSettings, history, totals, storageError, record };
}
