import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const COLUMNS = ["To Do", "In Progress", "In Review", "Done"];

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const column = (page: Page, name: string) =>
  board(page).getByRole("region", { name: new RegExp(`^${name}, \\d+ tasks?$`) });

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("element has no box");
  return rect;
}

test("the board shows four columns in order, To Do first", async ({ page }) => {
  await page.goto("/");
  await expect(column(page, "To Do")).toBeVisible();
  const headings = board(page).getByRole("heading", { level: 2 });
  await expect(headings).toHaveText(COLUMNS);
});

test("the skeleton and the loaded board share the same column box", async ({ page }) => {
  await page.goto("/");
  const skeletonColumn = page.locator("[data-skeleton-column]").first();
  await expect(skeletonColumn).toBeVisible();
  const before = await box(skeletonColumn);

  const loadedColumn = column(page, "To Do");
  await expect(loadedColumn).toBeVisible();
  const after = await box(loadedColumn);

  expect(after).toEqual(before);
});

test("a card moves across all four columns by keyboard alone", async ({ page }) => {
  await page.goto("/");
  await expect(column(page, "To Do")).toBeVisible();
  const title = "Write onboarding checklist";

  // From the main landmark: the To Do column's "+", then the first card's right arrow.
  await page.locator("main").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Add task to To Do" })).toBeFocused();
  await page.keyboard.press("Tab");

  for (const [index, name] of COLUMNS.slice(1).entries()) {
    await expect(
      page.getByRole("button", { name: `Move ${title} right to ${name}` }),
    ).toBeFocused();
    await page.keyboard.press("Enter");

    const card = column(page, name).getByRole("article", { name: title });
    await expect(card).toBeVisible();
    await expect(card.locator(":focus")).toHaveCount(1);
    await expect(page.getByRole("status").filter({ hasText: "Moved" })).toHaveText(
      new RegExp(`^Moved ${title} to ${name}, position (\\d+) of \\1$`),
    );
    if (index < 2) continue;
    // At the last column there is no right arrow, so focus rests on the card's title.
    await expect(card.getByRole("button", { name: title, exact: true })).toBeFocused();
  }
});
