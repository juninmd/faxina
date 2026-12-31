/** True when running inside the Tauri desktop shell rather than a regular browser/PWA tab. */
export function isTauriRuntime(win: Window = window): boolean {
  return "__TAURI_INTERNALS__" in win;
}

/** Whether registering the offline service worker is safe in this environment. */
export function canRegisterServiceWorker(
  win: Window = window,
  nav: Navigator = navigator,
  isProd: boolean = import.meta.env.PROD,
): boolean {
  if (!isProd) return false;
  if (isTauriRuntime(win)) return false;
  if (!("serviceWorker" in nav)) return false;
  return win.location.protocol === "https:" || win.location.protocol === "http:";
}

/** Register the app-shell service worker when running as a production web app / PWA. */
export function registerServiceWorker(win: Window = window, nav: Navigator = navigator): void {
  if (!canRegisterServiceWorker(win, nav)) return;
  const register = () => {
    void nav.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Offline caching is a progressive enhancement; never interrupt app startup.
    });
  };
  if (win.document.readyState === "complete") register();
  else win.addEventListener("load", register, { once: true });
}
