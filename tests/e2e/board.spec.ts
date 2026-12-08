import type { Locator, Page } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { expect, test } from "./fixtures.ts";

const COLUMNS = ["To Do", "In Progress", "In Review", "Done"];

test.beforeEach(({ tasks }) => {
  tasks.seed(DEMO_TASKS);
});

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const column = (page: Page, name: string) =>
  board(page).getByRole("region", { name: new RegExp(`^${name}, \\d+ tasks?$`) });

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("element has no box");
  return rect;
}

/** A box measured from the board pane's corner. */
async function boxInBoard(page: Page, locator: Locator) {
  const [rect, pane] = await Promise.all([
    box(locator),
    box(page.getByRole("region", { name: "Board" })),
  ]);
  return { ...rect, x: rect.x - pane.x, y: rect.y - pane.y };
}

test("the board shows four columns in order, To Do first", async ({ page }) => {
  await page.goto("/");
  await expect(column(page, "To Do")).toBeVisible();
  const headings = board(page).getByRole("heading", { level: 2 });
  // The pane's own title, then the columns.
  await expect(headings).toHaveText(["Board", ...COLUMNS]);
});

test("the skeleton and the loaded board share the same column box", async ({ page, tasks }) => {
  const load = tasks.holdNextLoad();
  await page.goto("/");
  const skeletonColumn = page.locator("[data-skeleton-column]").first();
  await expect(skeletonColumn).toBeVisible();
  const before = await boxInBoard(page, skeletonColumn);
  const paneBefore = await box(page.getByRole("region", { name: "Board" }));

  load.release();
  const loadedColumn = column(page, "To Do");
  await expect(loadedColumn).toBeVisible();
  const after = await boxInBoard(page, loadedColumn);
  const paneAfter = await box(page.getByRole("region", { name: "Board" }));

  expect(after).toEqual(before);
  // The panes above the board hold their space while loading, so the board does not jump.
  expect(paneAfter.y).toBe(paneBefore.y);
  expect(paneAfter.x).toBe(paneBefore.x);
});

test("a card moves across all four columns by keyboard alone", async ({ page, tasks }) => {
  await page.goto("/");
  await expect(column(page, "To Do")).toBeVisible();
  const title = "Write onboarding checklist";

  // From the To Do column's "+", the next stop is the first card's right arrow.
  await page.getByRole("button", { name: "Add task to To Do" }).focus();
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

  await expect.poll(() => tasks.writes.length).toBe(3);
  await page.reload();
  await expect(column(page, "Done").getByRole("article", { name: title })).toBeVisible();
});

test("Tab reaches the first card from the top of the page, through the filters", async ({
  page,
}) => {
  await page.goto("/");
  const first = column(page, "To Do").getByRole("article").first();
  await expect(first).toBeVisible();
  const handle = first.getByRole("button", { name: "Write onboarding checklist", exact: true });

  await page.locator("main").focus();
  const stops: string[] = [];
  for (let step = 0; step < 60; step += 1) {
    await page.keyboard.press("Tab");
    const name = await page.evaluate(
      () =>
        document.activeElement?.getAttribute("aria-label") ??
        document.activeElement?.getAttribute("placeholder") ??
        document.activeElement?.textContent.trim() ??
        "",
    );
    stops.push(name);
    if (await handle.evaluate((element) => element === document.activeElement)) break;
  }

  await expect(handle).toBeFocused();
  // Every stop is in reading order: the filters come before the first column's cards.
  const filter = stops.indexOf("Filter by title");
  const add = stops.indexOf("Add task to To Do");
  expect(filter).toBeGreaterThanOrEqual(0);
  expect(add).toBeGreaterThan(filter);
  expect(stops.at(-1)).toBe("Write onboarding checklist");
});

test("a plain press outside the drawer, on the page heading, closes it", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, "on a phone the drawer covers the heading");
  await page.goto("/");
  const title = "Write onboarding checklist";
  await column(page, "To Do").getByRole("button", { name: title, exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  // The drawer hides the page from assistive tech while open, so find the heading as an element.
  await page.locator("h1", { hasText: "Board" }).click();

  await expect(page.getByRole("dialog")).toBeHidden();
});
