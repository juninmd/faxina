import { expect, mock, test } from "bun:test";
import { act } from "react";
import { render, withDom } from "../../test/dom";
import type { ViewNode } from "../lib/api";
import { SCAN_BUSY } from "../lib/scanCancel";

withDom();

const deferred = <T,>() => {
  let resolve: (v: T) => void = () => undefined;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const view = { path: "/a", size: 1, files: 1, children: [] } as unknown as ViewNode;
const started = deferred<ViewNode>();
const suggestions = deferred<never[]>();
const startScan = mock((_path: string, _depth: number) => started.promise);

mock.module("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));
mock.module("../lib/api", () => ({
  api: {
    startScan,
    suggestions: () => suggestions.promise,
    diskInfo: async () => null,
  },
}));

const { useScan } = await import("./useScan");

test("a start refused while the first scan finishes does not leave the busy message up", async () => {
  let scan!: ReturnType<typeof useScan>;
  function Probe() {
    scan = useScan();
    return null;
  }
  await render(<Probe />);

  let first!: Promise<void>;
  await act(async () => {
    first = scan.scan("/a");
  });
  // The tree arrived; the first scan now waits on its suggestions.
  await act(async () => started.resolve(view));
  await act(async () => scan.scan("/b"));
  expect(startScan).toHaveBeenCalledTimes(1);
  expect(scan.error).toBe(SCAN_BUSY);

  await act(async () => {
    suggestions.resolve([]);
    await first;
  });
  expect(scan.error).toBe("");
  expect(scan.view).toBe(view);
});
