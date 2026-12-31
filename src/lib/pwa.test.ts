import { describe, expect, test } from "bun:test";
import { canRegisterServiceWorker, isTauriRuntime } from "./pwa";

const fakeWindow = (protocol: string, extra: Record<string, unknown> = {}) =>
  ({ location: { protocol }, ...extra }) as unknown as Window;

const fakeNav = (hasSw: boolean) => (hasSw ? { serviceWorker: {} } : {}) as unknown as Navigator;

describe("pwa", () => {
  test("detects the Tauri desktop runtime", () => {
    expect(isTauriRuntime(fakeWindow("https:"))).toBe(false);
    expect(isTauriRuntime(fakeWindow("http:", { __TAURI_INTERNALS__: {} }))).toBe(true);
  });

  test("only registers the service worker in production web/PWA contexts", () => {
    expect(canRegisterServiceWorker(fakeWindow("https:"), fakeNav(true), true)).toBe(true);
    expect(canRegisterServiceWorker(fakeWindow("http:"), fakeNav(true), true)).toBe(true);
    expect(canRegisterServiceWorker(fakeWindow("https:"), fakeNav(true), false)).toBe(false);
    expect(canRegisterServiceWorker(fakeWindow("tauri:"), fakeNav(true), true)).toBe(false);
    expect(canRegisterServiceWorker(fakeWindow("http:", { __TAURI_INTERNALS__: {} }), fakeNav(true), true)).toBe(false);
    expect(canRegisterServiceWorker(fakeWindow("https:"), fakeNav(false), true)).toBe(false);
  });
});
