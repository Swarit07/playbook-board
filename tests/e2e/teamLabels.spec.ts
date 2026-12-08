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
  await page.getByRole("option", { name: 'Create "Dee Ray"' }).click();

  await expect(assignees(page)).toHaveAccessibleName("Assignees: Dee Ray");
  await expect.poll(() => tasks.members.map((member) => member.name)).toEqual(["Dee Ray"]);
  await expect.poll(() => tasks.assignees.length).toBe(1);
  await page.keyboard.press("Escape");
  await drawer(page).getByRole("button", { name: "Close task" }).click();
  await expect(card(page).getByRole("img", { name: "Dee Ray" })).toBeVisible();
});

test("a pick by click or by Enter keeps the picker open for more, and Escape closes it", async ({
  page,
  tasks,
}) => {
  tasks.seedMembers(["Ada Lee", "Bo Chen"]);
  await openTask(page);
  await openPicker(page, assignees(page), "Search assignees");
  const search = page.getByRole("combobox", { name: "Search assignees" });

  await page.getByRole("option", { name: /Ada Lee/ }).click();
  await expect(assignees(page)).toHaveAccessibleName("Assignees: Ada Lee");
  await expect(search).toBeVisible();

  await page.keyboard.type("Cy");
  await page.getByRole("option", { name: 'Create "Cy"' }).click();
  await expect(assignees(page)).toHaveAccessibleName(/Cy/);
  await expect(search).toBeVisible();

  await search.focus();
  await page.keyboard.type("Bo");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(assignees(page)).toHaveAccessibleName(/Bo Chen/);
  await expect(search).toBeVisible();

  await page.keyboard.type("Di");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(assignees(page)).toHaveAccessibleName(/Di/);
  await expect(search).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();
  await expect(assignees(page)).toBeFocused();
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

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Sidebar" });

/** Runs `step` with the sidebar in view: on a phone it is a drawer, opened and then closed. */
async function inSidebar(page: Page, step: () => Promise<void>) {
  if (isPhone(page)) await page.getByRole("button", { name: "Open navigation" }).click();
  await step();
  if (isPhone(page)) {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Open navigation" })).toBeFocused();
  }
}

async function addMember(page: Page, name: string) {
  await sidebar(page).getByRole("textbox", { name: "Name" }).fill(name);
  await sidebar(page).getByRole("button", { name: "Add member" }).click();
  await expect(sidebar(page).getByRole("list", { name: "Team members" })).toContainText(name);
}

/** Opens a task, picks or creates each of `names` in one picker, and closes the task. */
async function pickFor(page: Page, title: string, which: "assignees" | "labels", names: string[]) {
  await card(page, title).getByRole("button", { name: title, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: new RegExp(title) });
  const trigger = dialog.getByRole("combobox", {
    name: new RegExp(`^${which === "assignees" ? "Assignees" : "Labels"}:`),
  });
  for (const name of names) {
    await trigger.focus();
    await page.keyboard.press("ArrowDown");
    const search = page.getByRole("combobox", { name: `Search ${which}` });
    await expect(search).toBeFocused();
    await page.keyboard.type(name);
    await expect(search).toHaveValue(name);
    // The one row for the whole name, the person's or the one that creates it; a row for part of
    // the name, left from typing, never matches.
    const only = page.getByRole("option").filter({ hasText: name });
    await expect(only).toHaveCount(1);
    const creating = (await only.textContent())?.includes("Create") ?? false;
    await only.click();
    // Creating closes the picker; choosing leaves it open for more.
    if (!creating) await page.keyboard.press("Escape");
    await expect(trigger).toHaveAccessibleName(new RegExp(name));
  }
  await dialog.getByRole("button", { name: "Close task" }).click();
  await expect(dialog).toBeHidden();
}

test("several people and labels on a task show on its card, and removing one updates every card", async ({
  page,
  tasks,
}) => {
  const OTHER = "Plan the launch";
  tasks.seed([{ title: OTHER, status: "in_progress", position: 1000 }]);
  await page.goto("/");

  await inSidebar(page, async () => {
    await addMember(page, "Ada Lee");
    await addMember(page, "Bo Chen");
  });
  for (const title of [TITLE, OTHER]) {
    await pickFor(page, title, "assignees", ["Ada Lee", "Bo Chen"]);
    await pickFor(page, title, "labels", ["Bug", "Docs"]);
  }
  for (const title of [TITLE, OTHER]) {
    await expect(card(page, title).getByRole("img", { name: "Ada Lee" })).toBeVisible();
    await expect(card(page, title).getByRole("img", { name: "Bo Chen" })).toBeVisible();
    await expect(card(page, title).getByRole("list", { name: "Labels" })).toHaveText(/Bug.*Docs/);
  }

  await inSidebar(page, async () => {
    await sidebar(page).getByRole("button", { name: "Remove Bo Chen" }).click();
  });
  await card(page).getByRole("button", { name: TITLE, exact: true }).click();
  await drawer(page).getByRole("button", { name: "Edit labels" }).click();
  const editor = page.getByRole("dialog", { name: "Edit labels" });
  await editor.getByRole("button", { name: "Delete Docs" }).click();
  await editor.getByRole("button", { name: "Delete label" }).click();
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await drawer(page).getByRole("button", { name: "Close task" }).click();

  for (const title of [TITLE, OTHER]) {
    await expect(card(page, title).getByRole("img", { name: "Ada Lee" })).toBeVisible();
    await expect(card(page, title).getByRole("img", { name: "Bo Chen" })).toHaveCount(0);
    await expect(card(page, title).getByRole("list", { name: "Labels" })).toHaveText("Bug");
  }
  await expect.poll(() => [tasks.members.length, tasks.labels.length]).toEqual([1, 1]);
  await expect.poll(() => [tasks.assignees.length, tasks.taskLabels.length]).toEqual([2, 2]);
});

test("the Team section works from the keyboard alone", async ({ page, tasks }) => {
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  await inSidebar(page, async () => {
    const name = sidebar(page).getByRole("textbox", { name: "Name" });
    await name.focus();
    await page.keyboard.type("Ada Lee");
    await page.keyboard.press("Enter");
    await expect(sidebar(page).getByRole("list", { name: "Team members" })).toContainText(
      "Ada Lee",
    );

    // The board's row under Boards comes just before the team.
    await sidebar(page)
      .getByRole("link", { name: /^My board/ })
      .focus();
    await page.keyboard.press("Tab");
    await expect(sidebar(page).getByRole("button", { name: "Rename Ada Lee" })).toBeFocused();
    await page.keyboard.press("Tab");
    const remove = sidebar(page).getByRole("button", { name: "Remove Ada Lee" });
    await expect(remove).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(name).toBeFocused();
    await expect(sidebar(page).getByText("No team members yet.")).toBeVisible();
  });
  await expect.poll(() => tasks.members.length).toBe(0);
});
