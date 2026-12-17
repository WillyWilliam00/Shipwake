import { expect, test } from "@playwright/test";

/** The profile on the demo data (a year of invented work). */
test("the profile follows the period and opens a day from the heatmap with the keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Profile" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your profile" })).toBeVisible();
  await expect(page).toHaveTitle("Your profile · Shipwake");
  const totals = page.getByLabel("Totals");
  await expect(totals).toContainText("Tasks");

  await page.getByRole("radio", { name: "3 months" }).click();
  await expect(page).toHaveURL(/period=3m/);
  await expect(totals).toContainText("vs the previous period");
  await expect(page.getByRole("table", { name: "Languages" })).toContainText(/Growing|Steady|Fading|New/);

  // one tab stop in the grid: the last day with work; Enter opens it
  const grid = page.getByRole("grid", { name: "Activity per day" });
  await grid.getByRole("button").and(page.locator('[tabindex="0"]')).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/day=\d{4}-\d{2}-\d{2}/);
  const day = page.getByRole("region", { name: /^Work on / });
  await expect(day.getByRole("link").first()).toBeVisible();

  // a filter keeps the period and goes to the URL too
  await page.getByLabel("Repository").click();
  await page.getByRole("option", { name: "northwind-shop/payments-api" }).click();
  await expect(page).toHaveURL(/repo=northwind-shop%2Fpayments-api/);
  await expect(page).toHaveURL(/period=3m/);
});

test("a technology page shows its use over time and what it is used with", async ({ page }) => {
  await page.goto("/tech");
  await page.getByRole("link", { name: "TypeScript", exact: true }).click();
  const usage = page.getByRole("region", { name: "Over time" });
  await expect(usage.getByText("First used")).toBeVisible();
  await expect(usage.getByRole("figure")).toBeVisible();
  await usage.getByRole("list", { name: "Used together with" }).getByRole("link").first().click();
  await expect(page.getByRole("region", { name: "Over time" })).toBeVisible();
});

test("the command palette goes to the profile", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Search or jump to/ }).click();
  await page.getByRole("option", { name: "Go to your profile" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your profile" })).toBeVisible();
});
