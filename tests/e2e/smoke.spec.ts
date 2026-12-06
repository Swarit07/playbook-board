import { expect, test } from "@playwright/test";

test("the built app serves the placeholder page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Playbook");
  await expect(page.getByRole("heading", { level: 1, name: "Playbook" })).toBeVisible();
});

test("a deep link falls back to the app", async ({ page }) => {
  await page.goto("/insights");
  await expect(page.getByRole("heading", { level: 1, name: "Playbook" })).toBeVisible();
});

test("the page text uses the self-hosted Geist font", async ({ page }) => {
  await page.goto("/");
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return document.fonts.check('16px "Geist"');
  });
  expect(loaded).toBe(true);
  await expect(page.locator("body")).toHaveCSS("font-family", /^"?Geist"?,/);
});
