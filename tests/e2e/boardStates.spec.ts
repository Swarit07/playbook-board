import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const COLUMNS = ["To Do", "In Progress", "In Review", "Done"];
/** The sample board's tasks, in the order it lists them. */
const SAMPLE_TITLES = [
  "Write the onboarding checklist for new teammates",
  "Collect feedback from the last planning review",
  "Draft the quarterly roadmap summary",
  "Prepare slides for the customer webinar",
  "Update the help article on exporting reports",
  "Tidy up unused project templates",
  "Review the new pricing page copy",
  "Check keyboard access on the settings screens",
  "Set up the shared team calendar",
  "Fix the broken link in the welcome email",
];

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const column = (page: Page, name: string) =>
  board(page).getByRole("region", { name: new RegExp(`^${name}, \\d+ tasks?$`) });
const card = (page: Page, title: string) => board(page).getByRole("article", { name: title });
const cardTitle = (page: Page, title: string) =>
  card(page, title).getByRole("button", { name: title, exact: true });
const drawer = (page: Page) => page.getByRole("dialog");
const emptyBoard = (page: Page) => page.getByRole("heading", { name: "Your board is empty" });
const demoTag = (page: Page) => page.getByText("Demo data", { exact: true });
const offlineBanner = (page: Page) =>
  page.getByRole("status").filter({ hasText: "You are offline." });

test.beforeEach(async ({ page }) => {
  // Due dates read relative to today: pin the calendar day, and let time run from there.
  await page.clock.install({ time: new Date("2026-12-07T10:00:00") });
});

/** Waits until the page has every write answered, so a reload loses nothing. */
async function settled(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      }),
    )
    .toBe(false);
}

async function loadSample(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Load sample board" }).click();
  await expect(board(page).getByRole("article")).toHaveCount(SAMPLE_TITLES.length);
}

test("Load sample board fills the columns with every due-date state, and keeps it", async ({
  page,
  tasks,
}) => {
  await page.goto("/");
  await expect(emptyBoard(page)).toBeVisible();
  await expect(demoTag(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Load sample board" }).click();

  for (const name of COLUMNS) {
    await expect(column(page, name).getByRole("article").first()).toBeVisible();
  }
  for (const title of SAMPLE_TITLES) await expect(card(page, title)).toBeVisible();
  for (const urgency of ["overdue", "today", "soon", "later"]) {
    await expect(board(page).locator(`[data-urgency=${urgency}]`).first()).toBeVisible();
  }
  // And at least one card with no due date at all.
  await expect
    .poll(() => board(page).locator("[data-urgency]").count())
    .toBeLessThan(SAMPLE_TITLES.length);
  await expect(demoTag(page)).toBeVisible();
  await expect.poll(() => tasks.writes).toEqual([`POST ${String(SAMPLE_TITLES.length)} rows`]);

  await settled(page);
  await page.reload();
  await expect(board(page).getByRole("article")).toHaveCount(SAMPLE_TITLES.length);
  await expect(demoTag(page)).toBeVisible();
});

test("deleting every sample task removes the Demo data tag", async ({ page, tasks }) => {
  await loadSample(page);
  await settled(page);

  for (const title of SAMPLE_TITLES) {
    await cardTitle(page, title).click();
    await drawer(page).getByRole("button", { name: "Delete task" }).click();
    await expect(drawer(page)).toBeHidden();
  }

  await expect(demoTag(page)).toHaveCount(0);
  await expect(emptyBoard(page)).toBeVisible();
  // Past the last Undo toast's 10 seconds.
  await page.clock.fastForward(10_500);
  await expect
    .poll(() => tasks.writes.filter((write) => write.startsWith("DELETE ")).length)
    .toBe(SAMPLE_TITLES.length);
  await settled(page);
  await page.reload();
  await expect(emptyBoard(page)).toBeVisible();
  await expect(demoTag(page)).toHaveCount(0);
});

test("the sample loads while the last task's Undo is up, and Undo puts it back beside it", async ({
  page,
  tasks,
}) => {
  tasks.seed([{ title: "Ship the beta", status: "todo", position: 500 }]);
  await page.goto("/");
  await cardTitle(page, "Ship the beta").click();
  await drawer(page).getByRole("button", { name: "Delete task" }).click();
  await expect(emptyBoard(page)).toBeVisible();

  await page.getByRole("button", { name: "Load sample board" }).click();

  await expect.poll(() => tasks.writes).toEqual([`POST ${String(SAMPLE_TITLES.length)} rows`]);
  await expect(board(page).getByRole("article")).toHaveCount(SAMPLE_TITLES.length);
  await expect(demoTag(page)).toBeVisible();

  await page.getByRole("button", { name: "Undo" }).click();

  await expect(card(page, "Ship the beta")).toBeVisible();
  await expect(board(page).getByRole("article")).toHaveCount(SAMPLE_TITLES.length + 1);
  await page.clock.fastForward(10_500);
  await settled(page);
  await page.reload();
  await expect(board(page).getByRole("article")).toHaveCount(SAMPLE_TITLES.length + 1);
  expect(tasks.writes.filter((write) => write.startsWith("DELETE "))).toEqual([]);
});

test("Add your first task opens the drawer with the title selected", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "Add your first task" }).click();

  const title = drawer(page).getByRole("textbox", { name: "Title" });
  await expect(title).toBeFocused();
  expect(
    await title.evaluate((field: HTMLTextAreaElement) =>
      field.value.slice(field.selectionStart, field.selectionEnd),
    ),
  ).toBe("Untitled task");
});

test("offline shows the banner, and a move made offline saves on reconnect", async ({
  page,
  context,
  tasks,
}) => {
  tasks.seed([{ title: "Ship the beta", status: "todo", position: 1000 }]);
  await page.goto("/");
  await expect(card(page, "Ship the beta")).toBeVisible();
  await expect(offlineBanner(page)).toHaveCount(0);

  await context.setOffline(true);
  await expect(offlineBanner(page)).toBeVisible();

  // Clear of the sticky top bar and of toasts, so the pointer lands on the card itself.
  await card(page, "Ship the beta").evaluate((element) => {
    element.scrollIntoView({ block: "center", behavior: "instant" });
  });
  await card(page, "Ship the beta").hover();
  await page.getByRole("button", { name: "Move Ship the beta right to In Progress" }).click();
  await expect(
    column(page, "In Progress").getByRole("article", { name: "Ship the beta" }),
  ).toBeVisible();
  expect(tasks.writes).toEqual([]);

  await context.setOffline(false);

  await expect(offlineBanner(page)).toHaveCount(0);
  await expect.poll(() => tasks.rows[0]?.status).toBe("in_progress");
  await settled(page);
  await page.reload();
  await expect(
    column(page, "In Progress").getByRole("article", { name: "Ship the beta" }),
  ).toBeVisible();
});

/** The board pane's top edge on the page, wherever the window is scrolled. */
async function boardTop(page: Page) {
  return page
    .getByRole("region", { name: "Board", exact: true })
    .evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
}

test("the board stays put while an empty board loads, and when the sample arrives", async ({
  page,
  tasks,
}) => {
  const load = tasks.holdNextLoad();
  await page.goto("/");
  await expect(page.locator("[data-skeleton-column]").first()).toBeVisible();
  const loading = await boardTop(page);

  load.release();
  await expect(emptyBoard(page)).toBeVisible();
  expect(await boardTop(page)).toBe(loading);

  await page.getByRole("button", { name: "Load sample board" }).click();
  await expect(board(page).getByRole("article")).toHaveCount(SAMPLE_TITLES.length);
  expect(await boardTop(page)).toBe(loading);
});

test("the sample board opens with the Due ahead axis in view, inside its well", async ({
  page,
}) => {
  await loadSample(page);
  const pane = page.getByRole("region", { name: "Due ahead" });
  const well = pane.locator("[data-kpi-well]");
  const axis = pane.locator("[data-timeline-axis]");
  await well.scrollIntoViewIfNeeded();
  await expect(axis).toBeVisible();
  await expect(axis.getByText("Today", { exact: true })).toBeInViewport();

  const [inner, outer] = await Promise.all([axis.boundingBox(), well.boundingBox()]);
  if (!inner || !outer) throw new Error("the axis or its well has no box");
  expect(inner.y).toBeGreaterThanOrEqual(outer.y);
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
  expect(inner.x).toBeGreaterThanOrEqual(outer.x);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
});
