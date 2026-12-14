import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS, type Report } from "../domain";
import { alertStep, alertText } from "./routineAlert";

const settings = { ...DEFAULT_SETTINGS, schedule: true, background: true, frequency: "Semanal", time: "09:00" };
const history = [{ date: new Date(2026, 11, 1, 20, 0).toISOString() } as Report];
const due = new Date(2026, 11, 8, 9, 0).toISOString();
const after = new Date(2026, 11, 8, 9, 5);
const base = { settings, history, now: after, notified: null, refreshedFor: null, loading: false };

describe("alertStep", () => {
  test("stays quiet before the routine is due or when the login start is off", () => {
    expect(alertStep({ ...base, now: new Date(2026, 11, 8, 8, 59) }).kind).toBe("idle");
    expect(alertStep({ ...base, settings: { ...settings, background: false } }).kind).toBe("idle");
    expect(alertStep({ ...base, settings: { ...settings, schedule: false } }).kind).toBe("idle");
  });

  test("measures the caches again before notifying, so the number is current", () => {
    expect(alertStep(base)).toEqual({ kind: "refresh", due });
    expect(alertStep({ ...base, refreshedFor: due, loading: true }).kind).toBe("idle");
    expect(alertStep({ ...base, refreshedFor: due })).toEqual({ kind: "notify", due });
  });

  test("notifies once per due date, even across restarts", () => {
    expect(alertStep({ ...base, refreshedFor: due, notified: due }).kind).toBe("idle");
    // A cleanup after the notice moves the next due date: that one notifies again.
    const later = [...history, { date: new Date(2026, 11, 8, 10, 0).toISOString() } as Report];
    expect(alertStep({ ...base, history: later, now: new Date(2026, 11, 15, 9, 1), notified: due }).kind).toBe(
      "refresh",
    );
  });
});

describe("alertText", () => {
  test("promises review, never a deletion", () => {
    expect(alertText(3 * 1024 ** 3).body).toContain("Nada foi apagado");
    expect(alertText(0).body).not.toContain("0 B");
  });
});
