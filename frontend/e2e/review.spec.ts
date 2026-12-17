import { expect, test } from "@playwright/test";

// It changes the demo database: once, at desktop width.
test.skip(({ isMobile }) => isMobile, "runs once, at desktop width");

test("review new technologies: keep, merge, not a technology, then undo in settings", async ({ page }) => {
  await page.goto("/tech");
  const review = page.locator("#review");
  await expect(review.getByRole("heading", { name: "New, to review" })).toBeVisible();

  // Where from?
  await review.getByRole("button", { name: "Where does pino come from?" }).click();
  const origins = page.getByRole("dialog", { name: "Where “pino” comes from" });
  await expect(origins.getByRole("heading", { name: /Tasks tagged with it/ })).toBeVisible();
  await page.keyboard.press("Escape");

  await review.getByRole("button", { name: "Keep pino" }).click();
  await expect(page.getByText("pino kept.")).toBeVisible();
  await expect(review.getByRole("button", { name: "Keep pino" })).toHaveCount(0);

  await review.getByRole("button", { name: "Merge ISML into another technology" }).click();
  const merge = page.getByRole("dialog", { name: "Merge “ISML”" });
  await merge.getByRole("combobox", { name: "Into technology" }).click();
  await page.getByRole("option", { name: "SFRA", exact: true }).click();
  await merge.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Merged ISML into SFRA.")).toBeVisible();

  await review.getByRole("button", { name: "zsh is not a technology" }).click();
  const confirm = page.getByRole("alertdialog", { name: "“zsh” is not a technology?" });
  await expect(confirm).toContainText("It is removed from 1 task(s)");
  await confirm.getByRole("button", { name: "Not a technology" }).click();
  await expect(page.getByText("zsh removed; it will not come back as a technology.")).toBeVisible();
  await expect(page.locator("#review")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "zsh", exact: true })).toHaveCount(0);

  await page.goto("/settings");
  await page.getByRole("button", { name: "Let zsh be a technology again" }).click();
  await expect(page.getByText("zsh can be a technology again.")).toBeVisible();
});
