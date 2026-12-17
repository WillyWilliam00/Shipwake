import { expect, test, type Page } from "@playwright/test";

/** Every page, with the demo data (invented: northwind-shop, alex-rivera). */
const PAGES = [
  "/",
  "/search?q=webhook",
  "/tech",
  "/profile",
  "/profile?period=all&day=2026-01-01",
  "/task/1",
  "/settings",
  "/setup?step=3",
  "/setup?step=5",
  "/setup?step=6",
];

const horizontalOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe("no horizontal scrolling", () => {
  for (const path of PAGES) {
    test(path, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("main h1")).toBeVisible();
      await expect(page.getByRole("status", { name: "Loading…" })).toHaveCount(0);
      expect(await horizontalOverflow(page)).toBe(0);
      // the narrowest phones too
      await page.setViewportSize({ width: 320, height: 700 });
      expect(await horizontalOverflow(page)).toBe(0);
    });
  }

  test("a technology page", async ({ page }) => {
    await page.goto("/tech");
    await page.getByRole("link", { name: "SFRA", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "SFRA" })).toBeVisible();
    expect(await horizontalOverflow(page)).toBe(0);
  });
});

test("a task page shows what was done, its learnings and its sources", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Recent work" })).toBeVisible();
  const first = page.getByRole("main").getByRole("heading", { level: 4 }).first().getByRole("link");
  const title = await first.textContent();
  await first.click();
  await expect(page.getByRole("heading", { level: 1, name: title ?? "" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Summary" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pull requests and commits" })).toBeVisible();
  await expect(page.locator('a[href^="https://github.com/northwind-shop/"]').first()).toBeVisible();
  await expect(page).toHaveTitle(`${title} · Shipwake`);
});

test("the setup wizard walks through its steps", async ({ page }) => {
  await page.goto("/setup");
  await expect(page.getByRole("heading", { level: 1, name: "Set up Shipwake" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Requirements" })).toBeVisible();
  await expect(page.getByText("Claude Code or Codex", { exact: true })).toBeVisible();
  for (const step of ["GitHub account", "Repositories", "Branches", "Agent skills", "History"]) {
    await page.getByRole("link", { name: "Next" }).click();
    await expect(page.getByRole("heading", { level: 2, name: step })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Next" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Finish setup" })).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Agent skills" })).toBeVisible();
});
