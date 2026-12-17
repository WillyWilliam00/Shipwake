import { defineConfig, devices } from "@playwright/test";

// The built frontend (npm run build) served by the real server, in demo mode, on a fresh demo database in .dev/e2e.
// Never 8790 (an installed Shipwake), 8792/8793 (npm run dev) or 3773.
const port = process.env.SHIPWAKE_E2E_PORT ?? "8794";
const shipwake = "node --experimental-strip-types --disable-warning=ExperimentalWarning backend/src/dev.ts";
const db = ".dev/e2e/shipwake.db";

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // the review flow changes the demo database: one worker, files in order
  workers: 1,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "on-first-retry" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    {
      name: "phone",
      use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true },
    },
  ],
  webServer: {
    command: `${shipwake} --db ${db} demo && ${shipwake} --db ${db} --demo serve --local --port ${port}`,
    cwd: "..",
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    stdout: "ignore",
  },
});
