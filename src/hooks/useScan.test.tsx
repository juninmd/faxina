import { afterEach, expect, spyOn, test } from "bun:test";
import { act } from "react";
import { mockIpc, render, withDom } from "../../test/dom";
import { api, type DiskInfo, type Suggestion, type ViewNode } from "../lib/api";
import { SCAN_BUSY } from "../lib/scanCancel";
import { useScan } from "./useScan";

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
const suggestions = deferred<Suggestion[]>();
// Spies on the shared `api` object, restored after each test: `mock.module` would leak into
// every other test file of the run.
const spies = [
  spyOn(api, "startScan").mockImplementation(() => started.promise),
  spyOn(api, "suggestions").mockImplementation(() => suggestions.promise),
  spyOn(api, "diskInfo").mockImplementation(async () => null as unknown as DiskInfo),
];
const startScan = spies[0];
afterEach(() => {
  for (const s of spies) s.mockRestore();
});

// The probe hands the hook's latest state to the test; it lives at module level so React keeps
// the same component (and its state) across renders.
let scan!: ReturnType<typeof useScan>;
function Probe() {
  scan = useScan();
  return null;
}

test("a start refused while the first scan finishes does not leave the busy message up", async () => {
  mockIpc();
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
