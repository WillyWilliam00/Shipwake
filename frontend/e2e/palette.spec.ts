import { expect, test } from "@playwright/test";

test("Ctrl+K finds a task as you type and opens it with the keyboard", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Recent work" })).toBeVisible();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await page.keyboard.type("webhook");
  const task = palette
    .getByRole("option")
    .filter({ hasText: /webhook/i })
    .first();
  await expect(task).toBeVisible();
  const title = (await task.textContent()) ?? "";
  await task.hover();
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await expect(page).toHaveURL(/\/task\/\d+$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(title.replace(/[A-Z]+-\d+$/, "").trim());
});

test("the palette runs actions: go to settings", async ({ page }) => {
  await page.goto("/tech");
  await expect(page.getByRole("heading", { level: 1, name: "Technologies" })).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("settings");
  await page.getByRole("option", { name: "Go to settings" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
});
