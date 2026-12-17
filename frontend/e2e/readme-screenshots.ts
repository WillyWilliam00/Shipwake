// The README screenshots in docs/images, taken from the demo database (invented data only):
// `npm run screenshots -w @shipwake/frontend`. Not part of `npm run test:e2e` (playwright.screenshots.config.ts).
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const out = (name: string) => join(import.meta.dirname, "..", "..", "docs", "images", `${name}.png`);

const desktop = { viewport: { width: 1100, height: 760 }, deviceScaleFactor: 2 };
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

// `shipwake demo` records its last tasks just now, so the UI shows the queue being recorded for a minute: wait it out.
test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  await expect
    .poll(async () => ((await (await request.get("/api/activity")).json()) as { active: boolean }).active, {
      timeout: 100_000,
      intervals: [2_000],
    })
    .toBe(false);
});

async function open(page: Page, path: string, scheme: "light" | "dark") {
  // no view transitions: they fade the page in
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  await page.goto(path);
  await expect(page.locator("main h1")).toBeVisible();
  await expect(page.getByRole("status", { name: "Loading…" })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

test.describe("desktop", () => {
  test.use(desktop);

  test("home", async ({ page }) => {
    await open(page, "/", "light");
    await page.screenshot({ path: out("home-light") });
  });

  test("search", async ({ page }) => {
    await open(page, "/search?q=webhook", "light");
    await expect(page.getByRole("main").locator("mark").first()).toBeVisible();
    await page.screenshot({ path: out("search-light") });
  });

  test("technology review", async ({ page }) => {
    await open(page, "/tech", "dark");
    const review = page.locator("#review");
    await expect(review.getByRole("heading", { name: "New, to review" })).toBeVisible();
    await review.scrollIntoViewIfNeeded();
    await page.screenshot({ path: out("tech-review-dark") });
  });

  test("task", async ({ page }) => {
    await open(page, "/task/1", "light");
    await expect(page.getByRole("heading", { name: "Summary" })).toBeVisible();
    await page.screenshot({ path: out("task-light") });
  });

  test("profile", async ({ page }) => {
    await open(page, "/profile?period=12m", "light");
    await expect(page.getByLabel("Totals")).toContainText("Tasks");
    // let the charts finish drawing
    await page.waitForTimeout(1_000);
    await page.screenshot({ path: out("profile-light") });
  });

  test("profile activity", async ({ page }) => {
    await open(page, "/profile?period=12m", "dark");
    const grid = page.getByRole("grid", { name: "Activity per day" });
    await expect(grid).toBeVisible();
    await page.getByRole("heading", { name: "Activity", exact: true }).evaluate((h) => h.scrollIntoView());
    await page.waitForTimeout(1_000);
    await page.screenshot({ path: out("profile-activity-dark") });
  });

  test("palette", async ({ page }) => {
    await open(page, "/", "dark");
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await expect(palette).toBeVisible();
    await page.keyboard.type("webhook");
    await expect(palette.getByRole("option").first()).toBeVisible();
    await page.screenshot({ path: out("palette-dark") });
  });

  test("setup", async ({ page }) => {
    await open(page, "/setup?step=3", "light");
    await page.screenshot({ path: out("setup-light") });
  });
});

test.describe("phone", () => {
  test.use(phone);

  test("search", async ({ page }) => {
    await open(page, "/search?q=webhook", "light");
    await page.screenshot({ path: out("phone-search-light") });
  });

  test("home", async ({ page }) => {
    await open(page, "/", "dark");
    await page.screenshot({ path: out("phone-home-dark") });
  });
});
