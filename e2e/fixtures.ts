import { test as base, expect, type Page } from "@playwright/test";
import { type IpcCall, type IpcMockOptions, type IpcRecorder, installIpcMock } from "../test/ipc-mock";

/** Commands the page sent to the mocked backend, optionally only those named `cmd`. */
export async function ipcCalls(page: Page, cmd?: string): Promise<IpcCall[]> {
  const calls = await page.evaluate(() => (window as unknown as { __IPC__: IpcRecorder }).__IPC__.calls);
  return cmd ? calls.filter((c) => c.cmd === cmd) : calls;
}

export async function ipcDialogs(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __IPC__: IpcRecorder }).__IPC__.dialogs);
}

export const test = base.extend<{ ipc: IpcMockOptions; app: Page }>({
  ipc: [{}, { option: true }],
  app: async ({ page, ipc }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(installIpcMock, ipc);
    await page.goto("/");
    await use(page);
    // A command the mock does not know means the UI and the mock drifted apart.
    const unmocked = await page.evaluate(() => (window as unknown as { __IPC__: IpcRecorder }).__IPC__.unmocked);
    expect(unmocked, "commands without a mock").toEqual([]);
    expect(errors, "uncaught page errors").toEqual([]);
  },
});

export { expect };

/** Opens one of the four spaces from the rail, then a tab inside it when given. */
export async function open(page: Page, space: string, tab?: string): Promise<void> {
  await page.locator("nav button.rail-item", { hasText: space }).first().click();
  if (tab) await page.getByRole("tab", { name: tab }).click();
}

/** Waits for the black hole that runs every removal to finish and hand the screen back. */
export async function holeDone(page: Page): Promise<void> {
  await expect(page.locator(".fixed.inset-0.z-50[role=status]")).toHaveCount(0, { timeout: 15_000 });
}
