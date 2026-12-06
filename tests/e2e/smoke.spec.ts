import { expect, test } from "@playwright/test";

test("the board is served at the root", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Board · Playbook");
  await expect(page.getByRole("heading", { level: 1, name: "Board" })).toBeVisible();
});

test("the page text uses the self-hosted Geist font", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Board" })).toBeVisible();
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return document.fonts.check('16px "Geist"');
  });
  expect(loaded).toBe(true);
  await expect(page.locator("body")).toHaveCSS("font-family", /^"?Geist"?,/);
});
