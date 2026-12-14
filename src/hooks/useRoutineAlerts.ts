import { disable, enable } from "@tauri-apps/plugin-autostart";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import type { Report, Settings } from "../domain";
import { notify } from "../lib/notify";
import { alertStep, alertText, NOTIFIED_ITEM } from "../lib/routineAlert";

const TICK_MS = 5 * 60 * 1000;

function readNotified(): string | null {
  try {
    return localStorage.getItem(NOTIFIED_ITEM);
  } catch {
    return null;
  }
}

function saveNotified(due: string) {
  try {
    localStorage.setItem(NOTIFIED_ITEM, due);
  } catch {
    // Storage off: the worst case is one repeated notice after a restart.
  }
}

/**
 * The routine reminder that reaches the user with the window closed: the login start (autostart
 * with `--background`, see `background.rs`) keeps the app in the tray, and this hook notifies once
 * per due date with a freshly measured cache total. It only measures; removal still needs the user.
 */
export function useRoutineAlerts({
  settings,
  setSettings,
  history,
  reclaimable,
  loading,
  scanned,
  refresh,
}: {
  settings: Settings;
  setSettings: Dispatch<SetStateAction<Settings>>;
  history: Report[];
  reclaimable: number;
  loading: boolean;
  /** At least one cache analysis has finished. */
  scanned: boolean;
  refresh: (opts?: { quiet?: boolean }) => Promise<void> | void;
}) {
  const [now, setNow] = useState(() => new Date());
  const [error, setError] = useState("");
  const refreshedFor = useRef<string | null>(null);
  const [measuredAt, setMeasuredAt] = useState<Date | null>(null);

  // Stamp the end of every cache analysis, the one the app runs at startup included.
  useEffect(() => {
    if (scanned && !loading) setMeasuredAt(new Date());
  }, [scanned, loading]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const step = alertStep({
      settings,
      history,
      now,
      notified: readNotified(),
      refreshedFor: refreshedFor.current,
      loading,
      measuredAt,
    });
    if (step.kind === "refresh") {
      refreshedFor.current = step.due;
      void refresh({ quiet: true });
    } else if (step.kind === "notify") {
      saveNotified(step.due);
      const { title, body } = alertText(reclaimable);
      notify(title, body).catch((e) => console.error(e));
    }
  }, [settings, history, now, loading, measuredAt, reclaimable, refresh]);

  const setBackground = useCallback(
    async (on: boolean) => {
      setError("");
      try {
        await (on ? enable() : disable());
        // Functional update: a setting changed while the OS call ran must not be lost.
        setSettings((s) => ({ ...s, background: on }));
      } catch (e) {
        setError(`Não foi possível ${on ? "ligar" : "desligar"} o início com o sistema: ${String(e)}`);
      }
    },
    [setSettings],
  );

  return { setBackground, backgroundError: error };
}
