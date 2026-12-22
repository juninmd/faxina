import { afterEach } from "bun:test";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Swallow } from "../src/components/types";
import { type IpcCall, type IpcMockOptions, type IpcRecorder, installIpcMock } from "./ipc-mock";

/** Unmounts what a test file rendered after each test, so no state leaks into the next one. */
export function withDom(): void {
  let roots: Root[] = [];
  afterEach(() => {
    for (const root of roots) act(() => root.unmount());
    roots = [];
    document.body.innerHTML = "";
  });
  mounted = (root) => roots.push(root);
}

let mounted: (root: Root) => void = () => undefined;

export function mockIpc(options: IpcMockOptions = {}): IpcRecorder {
  installIpcMock(options);
  return (window as unknown as { __IPC__: IpcRecorder }).__IPC__;
}

export const callsOf = (ipc: IpcRecorder, cmd: string): IpcCall[] => ipc.calls.filter((c) => c.cmd === cmd);

export async function render(node: ReactNode): Promise<HTMLElement> {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  mounted(root);
  await act(async () => root.render(node));
  return host;
}

/** Clicks inside `act` and lets the promises it started (IPC, native dialogs) settle. */
export async function click(el: Element | null | undefined): Promise<void> {
  if (!(el instanceof HTMLElement)) throw new Error("nothing to click");
  await act(async () => el.click());
}

/** A click with Shift held, as the browser delivers it to a checkbox. */
export async function shiftClick(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: true }));
  });
}

export function button(host: HTMLElement, text: RegExp | string): HTMLButtonElement {
  const all = [...host.querySelectorAll("button")];
  const hit = all.find((b) =>
    typeof text === "string" ? b.textContent?.trim() === text : text.test(b.textContent ?? ""),
  );
  if (!hit) throw new Error(`no button ${text}; have: ${all.map((b) => b.textContent?.trim()).join(" | ")}`);
  return hit;
}

/** The checkbox of the row that shows this path. */
export function rowBox(host: HTMLElement, path: string): HTMLInputElement {
  const box = host.querySelector(`label[data-path="${path}"] input[type=checkbox]`);
  if (!(box instanceof HTMLInputElement)) throw new Error(`no row for ${path}`);
  return box;
}

/** A swallow that skips the animation: runs the removal, then the follow-up, and keeps the keys. */
export function instantSwallow(): Swallow & { keys: string[][] } {
  const keys: string[][] = [];
  const swallow = async (k: Iterable<string>, action: () => Promise<unknown>, after: () => void | Promise<void>) => {
    keys.push([...k]);
    await action();
    await after();
  };
  return Object.assign(swallow, { keys });
}
