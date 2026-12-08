import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const TITLE = "Ship the beta";

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const card = (page: Page, title = TITLE) => board(page).getByRole("article", { name: title });
const drawer = (page: Page) => page.getByRole("dialog");
const subtaskList = (page: Page) => drawer(page).getByRole("region", { name: "Subtasks" });
/** A card by its task, found even while the open drawer hides the board from assistive tech. */
const cardOf = (page: Page, id: string) => page.locator(`[data-task-id="${id}"]`);
const addSubtask = (page: Page) => drawer(page).getByRole("textbox", { name: "New subtask" });
const composer = (page: Page) => drawer(page).getByRole("textbox", { name: "Comment" });
const failedBlock = (page: Page) =>
  drawer(page).getByRole("alert").filter({ hasText: "This comment was not sent." });
const activity = (page: Page) => drawer(page).getByRole("list", { name: "Activity" });

async function openTask(page: Page, title = TITLE) {
  await card(page, title).getByRole("button", { name: title, exact: true }).click();
  await expect(drawer(page)).toBeVisible();
}

async function closeDrawer(page: Page) {
  await drawer(page).getByRole("button", { name: "Close task" }).click();
  await expect(drawer(page)).toHaveCount(0);
}

/** Opens a picker from the keyboard and waits for its search to take focus. */
async function openPicker(page: Page, name: RegExp, search: string) {
  await drawer(page).getByRole("combobox", { name }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("combobox", { name: search })).toBeFocused();
}

/** Picks the one option named `name`, once the search holds the whole name. */
async function pick(page: Page, search: string, name: string) {
  const field = page.getByRole("combobox", { name: search });
  await field.fill(name);
  await expect(field).toHaveValue(name);
  const option = page.getByRole("option").filter({ hasText: name });
  await expect(option).toHaveCount(1);
  await option.click();
  await page.keyboard.press("Escape");
}

/** Presses Tab until `target` has focus, failing after `max` presses. */
async function tabTo(page: Page, target: Locator, max = 20) {
  for (let n = 0; n < max; n++) {
    if (await target.evaluate((node) => node === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

const titlesInOrder = (page: Page) =>
  subtaskList(page)
    .getByRole("checkbox")
    .evaluateAll((boxes) => boxes.map((box) => box.closest("label")?.textContent ?? ""));

const savedOrder = (tasks: { subtasks: { title: string; position: number }[] }) =>
  [...tasks.subtasks].sort((a, b) => a.position - b.position).map((row) => row.title);

let taskId = "";
let otherId = "";

test.beforeEach(async ({ page, tasks }) => {
  tasks.seed([
    { title: TITLE, status: "todo", position: 1000 },
    { title: "Book the room", status: "todo", position: 2000 },
  ]);
  taskId = tasks.rows[0]?.id ?? "";
  otherId = tasks.rows[1]?.id ?? "";
  await page.clock.install({ time: new Date("2026-12-07T10:00:00") });
});

test("every change to a task shows in its activity, none of it written by the page", async ({
  page,
  tasks,
}) => {
  tasks.seedMembers(["Ada Lee"]);
  tasks.seedLabels(["Bug"]);
  const activityWrites: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/rest/v1/task_activity") && request.method() !== "GET") {
      activityWrites.push(request.method());
    }
  });
  await page.goto("/");
  await openTask(page);

  const title = drawer(page).getByRole("textbox", { name: "Title" });
  await title.fill("Ship the public beta");
  await page.keyboard.press("Enter");
  await drawer(page).getByRole("textbox", { name: "Description" }).fill("Cover the drawer.");
  await title.focus();
  await drawer(page)
    .getByRole("radiogroup", { name: "Priority" })
    .getByRole("radio", { name: "Urgent" })
    .click();
  await drawer(page).getByRole("button", { name: "Due date: none" }).click();
  await page
    .getByRole("dialog", { name: "Choose a due date" })
    .getByRole("button", { name: /December 20, 2026/ })
    .click();
  await drawer(page).getByRole("button", { name: "Status: To Do" }).click();
  await page.getByRole("menuitemradio", { name: "In Progress" }).click();

  await openPicker(page, /^Assignees:/, "Search assignees");
  await pick(page, "Search assignees", "Ada Lee");
  await openPicker(page, /^Labels:/, "Search labels");
  await pick(page, "Search labels", "Bug");
  await openPicker(page, /^Assignees:/, "Search assignees");
  await pick(page, "Search assignees", "Ada Lee");
  await openPicker(page, /^Labels:/, "Search labels");
  await pick(page, "Search labels", "Bug");

  await addSubtask(page).fill("Write the notes");
  await page.keyboard.press("Enter");
  const notes = subtaskList(page).getByRole("checkbox", { name: "Write the notes" });
  await notes.click();
  await expect(notes).toBeChecked();
  await expect.poll(() => tasks.activityOf(taskId)).toContain("subtask_checked");
  await notes.click();
  await expect(notes).not.toBeChecked();
  await expect.poll(() => tasks.activityOf(taskId)).toContain("subtask_unchecked");
  await drawer(page).getByRole("button", { name: "Remove Write the notes" }).click();

  const sentences = [
    "Created the task",
    "Renamed from “Ship the beta” to “Ship the public beta”",
    "Edited the description",
    "Changed priority from Medium to Urgent",
    "Set the due date to Dec 20",
    "Moved from To Do to In Progress",
    "Assigned Ada Lee",
    "Added the label Bug",
    "Unassigned Ada Lee",
    "Removed the label Bug",
    "Added the subtask “Write the notes”",
    "Checked off “Write the notes”",
    "Unchecked “Write the notes”",
    "Removed the subtask “Write the notes”",
  ];
  // Newest first.
  const rows = activity(page).getByRole("listitem");
  await expect(rows).toHaveCount(sentences.length);
  const shown = await rows.evaluateAll((items) =>
    items.map((item) => item.querySelector("[data-sentence]")?.textContent ?? ""),
  );
  expect(shown).toEqual(sentences.toReversed());
  expect(activityWrites).toEqual([]);
});

test("subtasks are added, checked, renamed, reordered and removed, and the card follows", async ({
  page,
  tasks,
}) => {
  await page.goto("/");
  await openTask(page);
  await expect(drawer(page).getByText("No subtasks yet.")).toBeVisible();

  for (const name of ["Outline", "Record", "Edit"]) {
    await addSubtask(page).fill(name);
    await page.keyboard.press("Enter");
  }
  await expect(cardOf(page, taskId)).toContainText("0 of 3 subtasks done");
  const outline = subtaskList(page).getByRole("checkbox", { name: "Outline" });
  await outline.click();
  await expect(outline).toBeChecked();
  await expect(cardOf(page, taskId)).toContainText("1 of 3 subtasks done");

  await drawer(page).getByRole("button", { name: "Rename Record" }).click();
  const rename = drawer(page).getByRole("textbox", { name: "Rename Record" });
  await rename.fill("Record the intro");
  await page.keyboard.press("Enter");
  await expect(subtaskList(page).getByRole("checkbox", { name: "Record the intro" })).toBeVisible();

  const handle = drawer(page).getByRole("button", { name: "Reorder Edit" });
  await handle.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Space");
  await expect.poll(() => titlesInOrder(page)).toEqual(["Edit", "Outline", "Record the intro"]);
  await expect.poll(() => savedOrder(tasks)).toEqual(["Edit", "Outline", "Record the intro"]);

  await drawer(page).getByRole("button", { name: "Remove Outline" }).click();
  await expect(cardOf(page, taskId)).toContainText("0 of 2 subtasks done");
  await expect
    .poll(() => tasks.subtasks.map((row) => row.title).sort())
    .toEqual(["Edit", "Record the intro"]);
  await expect(cardOf(page, otherId)).not.toContainText("subtasks done");
});

test("a comment sends with Cmd or Ctrl+Enter and shows at once", async ({ page, tasks }) => {
  tasks.seedComments(taskId, ["Earlier note"]);
  await page.goto("/");
  await openTask(page);
  const comments = drawer(page).getByRole("list", { name: "Comments" });
  await expect(comments.getByRole("listitem")).toHaveCount(1);

  await composer(page).fill("Looks good");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(composer(page)).toHaveValue("");
  await expect(comments.getByRole("listitem")).toHaveCount(2);
  await expect(comments.getByRole("listitem").last()).toContainText("Looks good");
  await expect
    .poll(() => tasks.comments.map((row) => row.body))
    .toEqual(["Earlier note", "Looks good"]);
});

test("a failed comment is kept through close and reopen, and Retry posts it once", async ({
  page,
  tasks,
}) => {
  await page.goto("/");
  await openTask(page);
  await expect(drawer(page).getByText("No comments yet.")).toBeVisible();
  tasks.failNextWrite(503);
  await composer(page).fill("Ready for review");
  await page.keyboard.press("ControlOrMeta+Enter");

  await expect(failedBlock(page)).toContainText("Ready for review");
  await expect(composer(page)).toHaveValue("");
  await closeDrawer(page);
  await openTask(page);
  await expect(failedBlock(page)).toContainText("Ready for review");

  await failedBlock(page).getByRole("button", { name: "Retry" }).click();
  await expect(failedBlock(page)).toHaveCount(0);
  await expect(
    drawer(page).getByRole("list", { name: "Comments" }).getByRole("listitem"),
  ).toHaveCount(1);
  await expect.poll(() => tasks.comments.map((row) => row.body)).toEqual(["Ready for review"]);
  expect(tasks.writes.filter((write) => write.startsWith("POST comments"))).toHaveLength(1);
});

test("Discard lets a failed comment go", async ({ page, tasks }) => {
  await page.goto("/");
  await openTask(page);
  tasks.failNextWrite(503);
  await composer(page).fill("Never mind");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(failedBlock(page)).toBeVisible();

  await failedBlock(page).getByRole("button", { name: "Discard" }).click();
  await expect(failedBlock(page)).toHaveCount(0);
  await expect(drawer(page).getByText("No comments yet.")).toBeVisible();
  await closeDrawer(page);
  await openTask(page);
  await expect(failedBlock(page)).toHaveCount(0);
  expect(tasks.comments).toEqual([]);
});

test("a comment that fails while new text is typed leaves the new text alone", async ({
  page,
  tasks,
}) => {
  await page.goto("/");
  await openTask(page);
  const held = tasks.holdNextWrite();
  tasks.failNextWrite(503);
  await composer(page).fill("First thought");
  await page.keyboard.press("ControlOrMeta+Enter");
  await composer(page).fill("Second thought");
  held.release();

  await expect(failedBlock(page)).toContainText("First thought");
  await expect(composer(page)).toHaveValue("Second thought");
});

test("a failed subtask write rolls back in the drawer, and Retry saves it", async ({
  page,
  tasks,
}) => {
  tasks.seedSubtasks(taskId, [{ title: "Outline" }, { title: "Record" }]);
  await page.goto("/");
  await expect(cardOf(page, taskId)).toContainText("0 of 2 subtasks done");
  await openTask(page);
  tasks.failNextWrite(503);
  const record = subtaskList(page).getByRole("checkbox", { name: "Record" });
  await record.click();

  const alert = drawer(page).getByRole("alert");
  await expect(alert).toContainText("subtask");
  await expect(record).not.toBeChecked();
  await expect(cardOf(page, taskId)).toContainText("0 of 2 subtasks done");
  expect(tasks.subtasks.every((row) => !row.is_done)).toBe(true);

  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(record).toBeChecked();
  await expect(cardOf(page, taskId)).toContainText("1 of 2 subtasks done");
  await expect.poll(() => tasks.subtasks.filter((row) => row.is_done).length).toBe(1);
  await expect(drawer(page).getByRole("alert")).toHaveCount(0);
});

test("a failed subtasks read shows no counts and is said once, in the drawer", async ({
  page,
  tasks,
}) => {
  tasks.seedSubtasks(taskId, [{ title: "Outline", done: true }, { title: "Record" }]);
  // The read and its one retry.
  tasks.failTimelineLoads("subtasks", 2);
  await page.goto("/");
  await openTask(page);
  const said = page.getByText(/Could not load the subtasks/);
  await expect(said).toHaveCount(1);
  await expect(drawer(page).getByText(/Could not load the subtasks/)).toBeVisible();
  for (const id of [taskId, otherId]) {
    await expect(cardOf(page, id)).not.toContainText("subtasks done");
  }
  await expect(addSubtask(page)).toBeDisabled();

  await drawer(page).getByRole("button", { name: "Retry" }).click();
  await expect(subtaskList(page).getByRole("checkbox")).toHaveCount(2);
  await expect(cardOf(page, taskId)).toContainText("1 of 2 subtasks done");
});

test("all three sections work from the keyboard", async ({ page, tasks }) => {
  tasks.seedSubtasks(taskId, [{ title: "Outline" }]);
  await page.goto("/");
  await openTask(page);

  await tabTo(page, addSubtask(page));
  await page.keyboard.type("Record");
  await page.keyboard.press("Enter");
  await expect(subtaskList(page).getByRole("checkbox", { name: "Record" })).toBeVisible();

  const outline = subtaskList(page).getByRole("checkbox", { name: "Outline" });
  await page.keyboard.press("Shift+Tab");
  for (
    let n = 0;
    n < 10 && !(await outline.evaluate((box) => box === document.activeElement));
    n++
  ) {
    await page.keyboard.press("Shift+Tab");
  }
  await expect(outline).toBeFocused();
  await page.keyboard.press("Space");
  await expect(outline).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(drawer(page).getByRole("button", { name: "Rename Outline" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Outline the talk");
  await page.keyboard.press("Enter");
  await expect(drawer(page).getByRole("button", { name: "Rename Outline the talk" })).toBeFocused();

  await tabTo(page, composer(page), 30);
  await page.keyboard.type("Done from the keyboard");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(
    drawer(page).getByRole("list", { name: "Comments" }).getByRole("listitem"),
  ).toContainText("Done from the keyboard");
  await expect(activity(page).getByText("Checked off “Outline”")).toBeVisible();
  await expect.poll(() => tasks.comments.length).toBe(1);
});

test("subtasks, comments and history past the server's row cap all load", async ({
  page,
  tasks,
}) => {
  const names = ["One", "Two", "Three", "Four", "Five"];
  tasks.seedSubtasks(
    taskId,
    names.map((title) => ({ title })),
  );
  tasks.seedComments(taskId, names);
  tasks.maxRows = 2;
  await page.goto("/");
  await expect(cardOf(page, taskId)).toContainText("0 of 5 subtasks done");
  await openTask(page);
  await expect(subtaskList(page).getByRole("checkbox")).toHaveCount(5);
  await expect(
    drawer(page).getByRole("list", { name: "Comments" }).getByRole("listitem"),
  ).toHaveCount(5);
  await expect(activity(page).getByRole("listitem")).toHaveCount(1);
});
