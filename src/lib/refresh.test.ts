import { describe, expect, test } from "bun:test";
import type { ViewNode } from "./api";
import { type ChangeReader, readAfterChange } from "./refresh";

const node = (path: string, size: number): ViewNode => ({ path, size }) as ViewNode;

const reader = (over: Partial<ChangeReader>): ChangeReader => ({
  getView: async (path) => node(path, path === "C:\\" ? 100 : 10),
  suggestions: async () => [],
  diskInfo: async () => null,
  ...over,
});

describe("readAfterChange", () => {
  test("falls back to the root view when the focused folder was removed", async () => {
    const api = reader({
      getView: async (path) => {
        if (path === "C:\\gone") throw new Error("not found");
        return node(path, path === "C:\\" ? 100 : 10);
      },
    });
    const r = await readAfterChange(api, "C:\\", "C:\\gone", 4);
    expect(r).toMatchObject({ ok: true, data: { view: { path: "C:\\" }, total: 100 } });
  });

  test("reports an unreadable root as a result instead of rejecting the caller", async () => {
    // App.tsx calls refresh bare: a rejection here is an unhandled promise rejection.
    const api = reader({
      getView: async () => {
        throw new Error("root unreadable");
      },
    });
    const r = await readAfterChange(api, "C:\\", "C:\\", 4);
    expect(r).toEqual({ ok: false, error: "Error: root unreadable" });
  });

  test("reports a failed disk read as a result", async () => {
    const api = reader({
      diskInfo: async () => {
        throw new Error("disk gone");
      },
    });
    const r = await readAfterChange(api, "C:\\", "C:\\", 4);
    expect(r).toEqual({ ok: false, error: "Error: disk gone" });
  });
});
