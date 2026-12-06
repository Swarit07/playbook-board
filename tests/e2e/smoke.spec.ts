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
