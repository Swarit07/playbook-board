import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import type { SeedTask } from "./tasksBackend.ts";

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const column = (page: Page, name: string) =>
  board(page).getByRole("region", { name: new RegExp(`^${name}, \\d+ tasks?$`) });
const card = (page: Page, title: string) => board(page).getByRole("article", { name: title });
const titles = (page: Page, name: string) => column(page, name).getByRole("heading", { level: 3 });
const shownTitles = (page: Page) => board(page).getByRole("heading", { level: 3 });
const quick = (page: Page, name: string) =>
  board(page).getByRole("radiogroup", { name: "Quick filter" }).getByRole("radio", { name });
const titleFilter = (page: Page) => board(page).getByRole("searchbox", { name: "Filter by title" });
const summary = (page: Page) => page.getByRole("list", { name: "Board summary" });
const menu = (page: Page) => page.getByRole("dialog", { name: "Command menu" });
const RAW_SERVER_TEXT = "raw server text";

// Today is pinned to Monday, Dec 7 2026; the week runs to Saturday, Dec 12.
const TASKS: SeedTask[] = [
  { title: "Alpha outage", status: "todo", priority: "urgent", position: 1000 },
  { title: "Hidden chore", status: "todo", priority: "low", position: 2000 },
  {
    title: "Beta launch",
    status: "todo",
    priority: "high",
    position: 3000,
    due_date: "2026-12-09",
  },
  { title: "Gamma notes", status: "in_progress", priority: "normal", position: 1000 },
  { title: "Xray fix", status: "in_progress", priority: "urgent", position: 2000 },
  {
    title: "Overdue report",
    status: "in_review",
    priority: "normal",
    position: 1000,
    due_date: "2026-12-01",
  },
];

test.beforeEach(async ({ page, tasks }) => {
  tasks.seed(TASKS);
  await page.clock.install({ time: new Date("2026-12-07T10:00:00") });
  await page.goto("/");
  await expect(card(page, "Alpha outage")).toBeVisible();
});

test.afterEach(async ({ page }) => {
  await expect(page.locator("body")).not.toContainText(RAW_SERVER_TEXT);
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

test("each filter narrows the board, they combine, and a reload keeps them", async ({ page }) => {
  await quick(page, "Urgent and high").click();
  await expect(shownTitles(page)).toHaveText(["Alpha outage", "Beta launch", "Xray fix"]);

  await quick(page, "Due this week").click();
  await expect(shownTitles(page)).toHaveText(["Beta launch"]);

  await quick(page, "All").click();
  await titleFilter(page).fill("a");
  await expect(shownTitles(page)).toHaveText([
    "Alpha outage",
    "Beta launch",
    "Gamma notes",
    "Xray fix",
  ]);
  await quick(page, "Urgent and high").click();
  await expect(shownTitles(page)).toHaveText(["Alpha outage", "Beta launch", "Xray fix"]);
  await expect(page).toHaveURL(/[?&]q=a(&|$)/);
  await expect(page).toHaveURL(/[?&]f=urgent(&|$)/);

  await page.reload();
  await expect(shownTitles(page)).toHaveText(["Alpha outage", "Beta launch", "Xray fix"]);
  await expect(titleFilter(page)).toHaveValue("a");
  await expect(quick(page, "Urgent and high")).toBeChecked();
});

test("Back undoes a quick filter, and typing does not add history", async ({ page }) => {
  await quick(page, "Urgent and high").click();
  await expect(shownTitles(page)).toHaveCount(3);
  await titleFilter(page).pressSequentially("Alp");
  await expect(shownTitles(page)).toHaveText(["Alpha outage"]);
  // A person cannot press Back within the moment the address takes to catch up.
  await expect(page).toHaveURL(/[?&]q=Alp(&|$)/);

  await page.goBack();

  await expect(page).not.toHaveURL(/f=urgent/);
  await expect(shownTitles(page)).toHaveCount(TASKS.length);
});

test("no matches says so, and Clear filters brings every task back", async ({ page }) => {
  await titleFilter(page).fill("nothing like this");
  await expect(board(page).getByText("No tasks match these filters.")).toBeVisible();
  await expect(summary(page)).toContainText(`${String(TASKS.length)} tasks`);

  await board(page)
    .getByText("No tasks match these filters.")
    .locator("..")
    .getByRole("button", { name: "Clear filters" })
    .click();

  await expect(shownTitles(page)).toHaveCount(TASKS.length);
  await expect(page).toHaveURL(/\/$/);
});

test("a drag while filtered lands below the card it was dropped under", async ({ page, tasks }) => {
  await quick(page, "Urgent and high").click();
  await expect(titles(page, "To Do")).toHaveText(["Alpha outage", "Beta launch"]);

  const handle = card(page, "Xray fix").getByRole("button", { name: "Xray fix", exact: true });
  await handle.focus();
  await page.keyboard.press("Space");
  await expect(board(page).getByRole("status").filter({ hasText: "Picked up" })).toBeVisible();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Space");
  await expect(board(page).getByRole("status").filter({ hasText: "Moved" })).toBeVisible();

  const filtered = await titles(page, "To Do").allTextContents();
  const at = filtered.indexOf("Xray fix");
  expect(at).toBeGreaterThanOrEqual(0);
  await settled(page);

  await board(page).getByRole("button", { name: "Clear filters" }).click();
  await expect(titles(page, "To Do")).toHaveCount(4);
  const full = await titles(page, "To Do").allTextContents();
  // Directly below the shown card above it, or directly above the first shown card.
  const neighbour = at > 0 ? filtered.at(at - 1) : filtered.at(at + 1);
  expect(neighbour).toBeDefined();
  const offset = at > 0 ? 1 : -1;
  expect(full[full.indexOf(neighbour ?? "") + offset]).toBe("Xray fix");
  expect(full.indexOf("Alpha outage")).toBeLessThan(full.indexOf("Hidden chore"));
  expect(full.indexOf("Hidden chore")).toBeLessThan(full.indexOf("Beta launch"));

  await page.reload();
  await expect(titles(page, "To Do")).toHaveText(full);
  expect(tasks.rows.find((row) => row.title === "Xray fix")?.status).toBe("todo");
});

test("the summary matches the board before and after a move", async ({ page }) => {
  await expect(summary(page)).toContainText(`${String(TASKS.length)} tasks`);
  await expect(summary(page)).toContainText("0 done");
  await expect(summary(page)).toContainText("1 overdue");

  // Clear of the sticky top bar and of toasts, so the pointer lands on the card itself.
  await card(page, "Overdue report").evaluate((element) => {
    element.scrollIntoView({ block: "center", behavior: "instant" });
  });
  await card(page, "Overdue report").hover();
  await page.getByRole("button", { name: "Move Overdue report right to Done" }).click();

  await expect(column(page, "Done")).toHaveAccessibleName("Done, 1 task");
  await expect(summary(page)).toContainText("1 done");
  await expect(summary(page)).toContainText("0 overdue");
  await expect(summary(page)).toContainText(`${String(TASKS.length)} tasks`);
});

test("Cmd or Ctrl + K opens the menu; a task opens from it and Go to Insights works", async ({
  page,
}) => {
  await page.locator("main").focus();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(menu(page)).toBeVisible();

  await page.keyboard.type("Beta");
  await menu(page)
    .getByRole("option", { name: /Beta launch/ })
    .click();
  await expect(page).toHaveURL(/\?task=[0-9a-f-]{36}$/);
  await expect(page.getByRole("dialog", { name: "Beta launch" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close task" }).click();

  await page.getByRole("button", { name: "Search tasks or run a command" }).click();
  await menu(page).getByRole("option", { name: "What is overdue?" }).click();
  await expect(menu(page)).toContainText("Overdue report");

  await page.keyboard.press("Escape");
  await page.locator("main").focus();
  await page.keyboard.press("ControlOrMeta+k");
  await menu(page).getByRole("option", { name: "Insights" }).click();
  await expect(page).toHaveURL(/\/insights$/);
  await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
});

test("a quick answer's Show these tasks narrows the board, survives a reload, and Back undoes it", async ({
  page,
}) => {
  await quick(page, "Urgent and high").click();
  await expect(shownTitles(page)).toHaveCount(3);

  await page.getByRole("button", { name: "Search tasks or run a command" }).click();
  await menu(page).getByRole("option", { name: "What is overdue?" }).click();
  await menu(page).getByRole("button", { name: "Show these tasks" }).click();

  await expect(shownTitles(page)).toHaveText(["Overdue report"]);
  await expect(board(page).getByText("1 task from a quick answer")).toBeVisible();
  await expect(quick(page, "All")).toBeChecked();
  await expect(page).toHaveURL(/[?&]t=[0-9a-f-]{36}$/);

  await page.reload();
  await expect(shownTitles(page)).toHaveText(["Overdue report"]);
  await expect(board(page).getByText("1 task from a quick answer")).toBeVisible();

  await page.goBack();
  await expect(shownTitles(page)).toHaveText(["Alpha outage", "Beta launch", "Xray fix"]);
  await expect(quick(page, "Urgent and high")).toBeChecked();
  await expect(board(page).getByText(/from a quick answer/)).toHaveCount(0);
});

test("switching tasks from the menu on a shared link never makes Close leave the app", async ({
  page,
  tasks,
}) => {
  const shared = tasks.rows.find((row) => row.title === "Alpha outage")?.id ?? "";
  // A shared link: an entry the app did not push.
  await page.goto(`/?task=${shared}`);
  const first = page.getByRole("dialog", { name: "Alpha outage" });
  await expect(first).toBeVisible();

  // Not from the title field: the shortcut is left alone while typing.
  await first.getByRole("button", { name: "Close task" }).focus();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(menu(page).getByRole("combobox")).toBeFocused();
  await page.keyboard.type("Beta");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Beta launch" })).toBeVisible();
  await page
    .getByRole("dialog", { name: "Beta launch" })
    .getByRole("button", { name: "Close task" })
    .click();

  await expect(page.getByRole("dialog", { name: "Beta launch" })).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
  // Close stayed on this entry, so Back reaches the board the test started on, not a blank page.
  await page.goBack();
  await expect(page).toHaveURL(/localhost:\d+\/$/);
  await expect(card(page, "Alpha outage")).toBeVisible();
});

test("a menu command clicked over an open drawer runs, and Back does not reopen the drawer", async ({
  page,
}) => {
  await card(page, "Gamma notes").getByRole("button", { name: "Gamma notes", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Gamma notes" });
  await expect(drawer).toBeVisible();
  await drawer.getByRole("button", { name: "Close task" }).focus();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(menu(page).getByRole("combobox")).toBeFocused();

  await menu(page).getByRole("option", { name: "Show urgent and high tasks" }).click();

  await expect(page).toHaveURL(/[?&]f=urgent(&|$)/);
  await expect(page).not.toHaveURL(/task=/);
  await expect(drawer).toBeHidden();
  await expect(shownTitles(page)).toHaveText(["Alpha outage", "Beta launch", "Xray fix"]);

  // As if the drawer had been closed first and the filter chosen after: Back undoes the filter.
  await page.goBack();
  await expect(page).not.toHaveURL(/f=urgent|task=/);
  await expect(drawer).toBeHidden();
  await expect(shownTitles(page)).toHaveCount(TASKS.length);
});
