import type { Page } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { expect, test } from "./fixtures.ts";

/** What the fake answers on every failure. Only fixed copy may reach the page. */
const RAW_SERVER_TEXT = "raw server text";

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const column = (page: Page, name: string) =>
  board(page).getByRole("region", { name: new RegExp(`^${name}, \\d+ tasks?$`) });
const card = (page: Page, title: string) => board(page).getByRole("article", { name: title });
const cardTitle = (page: Page, title: string) =>
  card(page, title).getByRole("button", { name: title, exact: true });
const drawer = (page: Page) => page.getByRole("dialog");
const titleField = (page: Page) => drawer(page).getByRole("textbox", { name: "Title" });
/** While the drawer is open the board behind it is hidden from the accessibility tree. */
const closeDrawer = async (page: Page) => {
  await drawer(page).getByRole("button", { name: "Close task" }).click();
  await expect(drawer(page)).toBeHidden();
};

test.beforeEach(async ({ page, tasks }) => {
  tasks.seed(DEMO_TASKS);
  // Due dates read relative to today: pin the calendar day, and let time run from there.
  await page.clock.install({ time: new Date("2026-12-07T10:00:00") });
});

/**
 * Waits until the page has every write answered, so a reload loses nothing. The leave-page warning
 * arms a task or two after the click that starts a write (the query cache tells React on a later
 * task), so it is read only once a frame and a task have passed.
 */
async function settled(page: Page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => setTimeout(resolve, 0));
      }),
  );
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

test("New task opens the drawer with the title selected, and a typed title saves", async ({
  page,
}) => {
  await page.goto("/");
  await expect(column(page, "To Do")).toBeVisible();

  await page.getByRole("button", { name: "New task" }).click();

  await expect(titleField(page)).toBeFocused();
  expect(
    await titleField(page).evaluate((field: HTMLTextAreaElement) =>
      field.value.slice(field.selectionStart, field.selectionEnd),
    ),
  ).toBe("Untitled task");
  await page.keyboard.type("Plan the offsite");
  await page.keyboard.press("Enter");

  await expect(drawer(page)).toHaveAccessibleName("Plan the offsite");
  await settled(page);
  await closeDrawer(page);
  await page.reload();
  await expect(
    column(page, "To Do").getByRole("article", { name: "Plan the offsite" }),
  ).toBeVisible();
});

test("each field saves and survives a reload", async ({ page, tasks }) => {
  await page.goto("/");
  await cardTitle(page, "Draft release notes").click();
  await expect(drawer(page)).toBeVisible();

  await drawer(page)
    .getByRole("radiogroup", { name: "Priority" })
    .getByRole("radio", { name: "Urgent" })
    .click();
  await drawer(page).getByRole("button", { name: "Due date: none" }).click();
  await page
    .getByRole("dialog", { name: "Choose a due date" })
    .getByRole("button", { name: /December 20, 2026/ })
    .click();
  const description = drawer(page).getByRole("textbox", { name: "Description" });
  await description.fill("Cover the drawer and the due dates.");
  await titleField(page).focus();
  await drawer(page).getByRole("button", { name: "Status: To Do" }).click();
  await page.getByRole("menuitemradio", { name: "In Review" }).click();

  await expect
    .poll(() => tasks.rows.find((row) => row.title === "Draft release notes")?.status)
    .toBe("in_review");
  await settled(page);
  await page.reload();

  // The drawer is still in the URL, so it opens again with the saved values.
  await expect(drawer(page).getByRole("textbox", { name: "Description" })).toHaveValue(
    "Cover the drawer and the due dates.",
  );
  await expect(
    drawer(page).getByRole("radiogroup", { name: "Priority" }).getByRole("radio", {
      name: "Urgent",
    }),
  ).toHaveAttribute("aria-checked", "true");
  await closeDrawer(page);
  const saved = column(page, "In Review").getByRole("article", { name: "Draft release notes" });
  await expect(saved).toContainText("Urgent");
  await expect(saved).toContainText("Dec 20");
});

test("a due date shows on the card", async ({ page }) => {
  await page.goto("/");
  await expect(card(page, "Plan customer interviews")).toContainText("Dec 24");
});

test("a failed save is announced in the drawer, and Retry works from the keyboard", async ({
  page,
  tasks,
}) => {
  await page.goto("/");
  await cardTitle(page, "Draft release notes").click();
  const priority = drawer(page).getByRole("radiogroup", { name: "Priority" });
  await expect(priority.getByRole("radio", { name: "Low" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  tasks.failNextWrite();

  await priority.getByRole("radio", { name: "High" }).click();

  const alert = drawer(page).getByRole("alert");
  await expect(alert).toHaveText(/Could not save the change\. Retry in a moment\./);
  await expect(priority.getByRole("radio", { name: "Low" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.locator("body")).not.toContainText(RAW_SERVER_TEXT);

  // Keyboard alone: back through the drawer's controls to Retry, without leaving the drawer.
  const retry = alert.getByRole("button", { name: "Retry" });
  for (let step = 0; step < 20; step += 1) {
    if (await retry.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("Shift+Tab");
    await expect(drawer(page)).toBeVisible();
  }
  await expect(retry).toBeFocused();
  await page.keyboard.press("Enter");

  await expect
    .poll(() => tasks.rows.find((row) => row.title === "Draft release notes")?.priority)
    .toBe("high");
  await expect(drawer(page)).toBeVisible();
  await expect(alert).toBeHidden();
  await expect(priority.getByRole("radio", { name: "High" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await closeDrawer(page);
  await expect(card(page, "Draft release notes")).toContainText("High");
});

test("Back closes the drawer and focus returns to the card", async ({ page }) => {
  await page.goto("/");
  await cardTitle(page, "Draft release notes").click();
  await expect(drawer(page)).toBeVisible();
  await expect(page).toHaveURL(/\?task=/);

  await page.goBack();

  await expect(drawer(page)).toBeHidden();
  await expect(page).not.toHaveURL(/\?task=/);
  await expect(cardTitle(page, "Draft release notes")).toBeFocused();
});

test("a bad ?task= value loads the board with no drawer and a clean URL", async ({ page }) => {
  await page.goto("/?task=not-a-task");

  await expect(card(page, "Draft release notes")).toBeVisible();
  await expect(page).not.toHaveURL(/\?task=/);
  await expect(drawer(page)).toBeHidden();
  await expect(page.locator("body")).not.toContainText("not-a-task");
});

test("Delete removes the card at once and sends the delete when the toast goes", async ({
  page,
  tasks,
}) => {
  await page.goto("/");
  await cardTitle(page, "Draft release notes").click();

  await drawer(page).getByRole("button", { name: "Delete task" }).click();

  await expect(drawer(page)).toBeHidden();
  await expect(card(page, "Draft release notes")).toHaveCount(0);
  await expect(cardTitle(page, "Plan customer interviews")).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Task deleted." })).toBeVisible();
  expect(tasks.writes).toEqual([]);

  // Past the Undo toast's 10 seconds.
  await page.clock.fastForward(10_500);
  await expect.poll(() => tasks.writes).toEqual([expect.stringMatching(/^DELETE /)]);
  await settled(page);
  await page.reload();
  await expect(card(page, "Write onboarding checklist")).toBeVisible();
  await expect(card(page, "Draft release notes")).toHaveCount(0);
});

test("Undo puts the card back where it was, with focus on it", async ({ page, tasks }) => {
  await page.goto("/");
  const todo = column(page, "To Do").getByRole("article");
  await expect(todo).toHaveCount(3);
  const before = await todo.allTextContents();
  await cardTitle(page, "Draft release notes").click();
  await drawer(page).getByRole("button", { name: "Delete task" }).click();
  await expect(card(page, "Draft release notes")).toHaveCount(0);

  await page.getByRole("button", { name: "Undo" }).click();

  await expect(cardTitle(page, "Draft release notes")).toBeFocused();
  expect(await todo.allTextContents()).toEqual(before);
  await page.clock.fastForward(10_500);
  await settled(page);
  expect(tasks.writes).toEqual([]);
});
