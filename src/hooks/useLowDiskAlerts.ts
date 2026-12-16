import { useEffect, useRef } from "react";
import { api } from "../lib/api";
import { LOW_DISK_ITEM, lowDiskStep, lowDiskText } from "../lib/lowDisk";
import { notify } from "../lib/notify";

const TICK_MS = 5 * 60 * 1000;

function readAlerted(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(LOW_DISK_ITEM) ?? "[]");
    return Array.isArray(value) ? value.filter((m): m is string => typeof m === "string") : [];
  } catch {
    return [];
  }
}

function saveAlerted(mounts: string[]) {
  try {
    localStorage.setItem(LOW_DISK_ITEM, JSON.stringify(mounts));
  } catch {
    // Storage off: the worst case is one repeated warning after a restart.
  }
}

/**
 * Notifies when a disk drops below `limit` percent free, once per crossing. Runs while the app is
 * open or in the tray (the login start of `background.rs`); it only reads disk sizes.
 */
export function useLowDiskAlerts(limit: number, reclaimable: number) {
  // The cache total only shapes the message: a new number must not trigger a check of its own.
  const cache = useRef(reclaimable);
  cache.current = reclaimable;

  useEffect(() => {
    if (limit <= 0) {
      saveAlerted([]);
      return;
    }
    let live = true;
    const check = () =>
      api.listDisks().then(
        (disks) => {
          if (!live) return;
          const step = lowDiskStep(disks, limit, readAlerted());
          saveAlerted(step.alerted);
          for (const d of step.notify) {
            const { title, body } = lowDiskText(d, cache.current);
            notify(title, body).catch((e) => console.error(e));
          }
        },
        () => undefined,
      );
    void check();
    const id = window.setInterval(check, TICK_MS);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [limit]);
}
