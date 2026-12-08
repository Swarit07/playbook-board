import type { Locator } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { expect, test } from "./fixtures.ts";

/** A computed style of an element or one of its pseudo-elements. */
const styleOf = (locator: Locator, property: string) =>
  locator.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);

test.beforeEach(({ tasks }) => {
  tasks.seed(DEMO_TASKS);
});

test("text sets at the font's own line height unless a style says otherwise", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await styleOf(page.locator("body"), "line-height")).toBe("normal");
});
