import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const TITLE = "Ship the beta";

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const card = (page: Page, title = TITLE) => board(page).getByRole("article", { name: title });
const drawer = (page: Page) => page.getByRole("dialog", { name: new RegExp(TITLE) });
const assignees = (page: Page) => drawer(page).getByRole("combobox", { name: /^Assignees:/ });
const labels = (page: Page) => drawer(page).getByRole("combobox", { name: /^Labels:/ });

async function openTask(page: Page) {
  await page.goto("/");
  await card(page).getByRole("button", { name: TITLE, exact: true }).click();
  await expect(drawer(page)).toBeVisible();
}

/** Opens a picker from the keyboard and waits for its search to take focus. */
async function openPicker(page: Page, trigger: ReturnType<typeof assignees>, search: string) {
  await trigger.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("combobox", { name: search })).toBeFocused();
}

test.beforeEach(({ tasks }) => {
  tasks.seed([{ title: TITLE, status: "todo", position: 1000 }]);
});

test("a new person typed in the picker is created and assigned, and shows on the card", async ({
  page,
  tasks,
}) => {
  await openTask(page);
  await openPicker(page, assignees(page), "Search assignees");
  await page.keyboard.type("Dee Ray");
  // Creating closes the picker.
  await page.getByRole("option", { name: 'Create "Dee Ray"' }).click();

  await expect(assignees(page)).toHaveAccessibleName("Assignees: Dee Ray");
  await expect.poll(() => tasks.members.map((member) => member.name)).toEqual(["Dee Ray"]);
  await expect.poll(() => tasks.assignees.length).toBe(1);
  await drawer(page).getByRole("button", { name: "Close task" }).click();
  await expect(card(page).getByRole("img", { name: "Dee Ray" })).toBeVisible();
});

test("a failed assignment rolls back in the drawer, and its Retry saves it", async ({
  page,
  tasks,
}) => {
  tasks.seedMembers(["Ada Lee"]);
  await openTask(page);
  await openPicker(page, assignees(page), "Search assignees");
  tasks.failNextWrite(503);
  await page.getByRole("option", { name: /Ada Lee/ }).click();
  await page.keyboard.press("Escape");

  const alert = drawer(page).getByRole("alert");
  await expect(alert).toContainText("Could not save all of the assignee changes.");
  await expect(assignees(page)).toHaveAccessibleName("Assignees: none");
  expect(tasks.assignees).toEqual([]);

  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(assignees(page)).toHaveAccessibleName("Assignees: Ada Lee");
  await expect.poll(() => tasks.assignees.length).toBe(1);
  await expect(drawer(page).getByRole("alert")).toHaveCount(0);
});

test("both pickers work from the keyboard alone", async ({ page, tasks }) => {
  tasks.seedMembers(["Ada Lee", "Bo Chen"]);
  tasks.seedLabels(["Bug", "Docs"]);
  await openTask(page);

  await openPicker(page, assignees(page), "Search assignees");
  await page.keyboard.type("Bo");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(assignees(page)).toBeFocused();
  await expect(assignees(page)).toHaveAccessibleName("Assignees: Bo Chen");

  await page.keyboard.press("Tab");
  await expect(labels(page)).toBeFocused();
  await openPicker(page, labels(page), "Search labels");
  await page.keyboard.type("Doc");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(labels(page)).toHaveAccessibleName("Labels: Docs");
  await expect(labels(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(drawer(page).getByRole("button", { name: "Edit labels" })).toBeFocused();

  await expect.poll(() => [tasks.assignees.length, tasks.taskLabels.length]).toEqual([1, 1]);
});
