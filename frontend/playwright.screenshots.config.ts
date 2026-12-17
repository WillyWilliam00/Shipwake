import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";

// The README screenshots (docs/images), from the same server and demo database as the e2e tests:
// `npm run screenshots -w @shipwake/frontend`. The demo data is invented (northwind-shop, alex-rivera).
export default defineConfig({
  ...base,
  testMatch: "readme-screenshots.ts",
  retries: 0,
  reporter: "list",
  projects: [{ name: "screenshots" }],
});
