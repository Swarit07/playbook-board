import type { Page } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { expect, test } from "./fixtures.ts";

const WIDGETS = ["Flow", "Completion", "By label", "Due next", "Priority mix", "Session"];
const widget = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
/** The page's own section headings, not the sidebar's. */
const headings = (page: Page) => page.getByRole("main").getByRole("heading", { level: 2 });

test.beforeEach(async ({ page, tasks }) => {
  tasks.seed(DEMO_TASKS);
  // Due dates read relative to today: pin the calendar day.
  await page.clock.install({ time: new Date("2026-12-07T10:00:00") });
});

test("shows every widget for the seeded tasks", async ({ page }) => {
  await page.goto("/insights");
  await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
  await expect(headings(page)).toHaveText(WIDGETS);
  await expect(page.getByText("Guest session active")).toBeVisible();
  await expect(page.getByRole("button", { name: /Plan customer interviews, To Do/ })).toBeVisible();
});

test("a reordered layout survives a reload, and Reset layout restores the default", async ({
  page,
}) => {
  await page.goto("/insights");
  await expect(headings(page)).toHaveText(WIDGETS);

  const handle = page.getByRole("button", { name: "Move Completion widget" });
  await handle.focus();
  await page.keyboard.press("Space");
  await expect(page.getByText(/Picked up Completion widget/)).toBeAttached();
  // The keyboard sensor starts listening for arrows one tick after the lift.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("Completion widget: position 1 of 6.")).toBeAttached();
  await page.keyboard.press("Space");
  await expect(page.getByText(/Moved Completion widget to position 1 of 6/)).toBeAttached();
  await expect(headings(page).first()).toHaveText("Completion");
  const reordered = await headings(page).allTextContents();

  await page.reload();
  await expect(headings(page)).toHaveText(reordered);

  await page.getByRole("button", { name: "Reset layout" }).click();
  await expect(headings(page)).toHaveText(WIDGETS);
  await page.reload();
  await expect(headings(page)).toHaveText(WIDGETS);
});

test("opening a task from a widget lands on the board with its drawer open", async ({ page }) => {
  await page.goto("/insights");
  await widget(page, "Due next")
    .getByRole("button", { name: /Plan customer interviews, To Do/ })
    .click();

  await expect(page).toHaveURL(/\/\?task=[0-9a-f-]{36}$/);
  await expect(page.getByRole("dialog")).toHaveAccessibleName("Plan customer interviews");

  await page.goBack();
  await expect(page).toHaveURL(/\/insights$/);
  await expect(headings(page)).toHaveText(WIDGETS);
});
