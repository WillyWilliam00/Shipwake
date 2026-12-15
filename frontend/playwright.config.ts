import { defineConfig, devices } from "@playwright/test";

// End-to-end tests arrive in phase 2 (with `npx playwright install chromium`); this is the wiring.
const webPort = process.env.DEVLOG_WEB_PORT ?? "8793";

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: `http://127.0.0.1:${webPort}`, trace: "on-first-retry" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev",
    cwd: "..",
    url: `http://127.0.0.1:${webPort}/api/health`,
    reuseExistingServer: !process.env.CI,
  },
});
