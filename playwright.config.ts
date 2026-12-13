import { defineConfig, devices } from "@playwright/test";

// Drives the React UI in headless Chromium against the mocked IPC in `test/ipc-mock.ts`.
// PW_CHROMIUM lets a machine with a preinstalled browser skip `playwright install`.
const executablePath = process.env.PW_CHROMIUM || undefined;

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  timeout: 30_000,
  use: {
    baseURL: "http://localhost:1420",
    trace: "off",
    screenshot: "only-on-failure",
    // The black hole has a short form for reduced motion; the flow under test is the same.
    reducedMotion: "reduce",
    locale: "pt-BR",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], launchOptions: { executablePath } } }],
  webServer: {
    command: "bun run dev",
    url: "http://localhost:1420",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
