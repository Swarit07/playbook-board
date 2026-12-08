import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

/*
 * The second migration changes the database under a deployed client, and the client may be
 * deployed before or after it. Each path it changes is run here against both schemas.
 */

const TITLE = "Ship the beta";
const SCHEMAS = ["0002", "0001"] as const;

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const card = (page: Page, title = TITLE) => board(page).getByRole("article", { name: title });
const drawer = (page: Page) => page.getByRole("dialog", { name: new RegExp(TITLE) });
const activity = (page: Page) => drawer(page).getByRole("list", { name: "Activity" });
const description = (page: Page) => drawer(page).getByRole("textbox", { name: "Description" });
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Sidebar" });
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const TOO_LONG = "Use 4000 characters or fewer.";

async function openTask(page: Page, title = TITLE) {
  await card(page, title).getByRole("button", { name: title, exact: true }).click();
  await expect(page.getByRole("dialog", { name: new RegExp(title) })).toBeVisible();
}

async function closeTask(page: Page) {
  await drawer(page).getByRole("button", { name: "Close task" }).click();
  await expect(drawer(page)).toHaveCount(0);
}

const sentences = (page: Page) =>
  activity(page)
    .getByRole("listitem")
    .evaluateAll((items) =>
      items.map((item) => item.querySelector("[data-sentence]")?.textContent ?? ""),
    );

for (const schema of SCHEMAS) {
  test.describe(`against the ${schema} schema`, () => {
    let taskId = "";

    test.beforeEach(({ tasks }) => {
      tasks.schema = schema;
      tasks.seed([{ title: TITLE, status: "todo", position: 1000 }]);
      taskId = tasks.rows[0]?.id ?? "";
    });

    test("a subtask rename saves, and is in the history once the database records it", async ({
      page,
      tasks,
    }) => {
      tasks.seedSubtasks(taskId, [{ title: "Outline" }]);
      await page.goto("/");
      await openTask(page);
      await drawer(page).getByRole("button", { name: "Rename Outline" }).click();
      await drawer(page).getByRole("textbox", { name: "Rename Outline" }).fill("Draft");
      await page.keyboard.press("Enter");
      await expect(drawer(page).getByRole("checkbox", { name: "Draft" })).toBeVisible();
      await expect.poll(() => tasks.subtasks.map((row) => row.title)).toEqual(["Draft"]);

      if (schema === "0002") {
        await expect(activity(page)).toContainText("Renamed the subtask “Outline” to “Draft”");
      } else {
        await expect
          .poll(() => tasks.writes.some((w) => w.startsWith("PATCH subtasks")))
          .toBe(true);
        await expect(activity(page).getByRole("listitem")).toHaveCount(1);
        expect(await sentences(page)).toEqual(["Created the task"]);
      }
      await expect(drawer(page).getByText("Could not load the activity.")).toHaveCount(0);
    });

    test("deleting a member or label shows on each task's history, by name once recorded", async ({
      page,
      tasks,
    }) => {
      const [ada] = tasks.seedMembers(["Ada Lee"]);
      const [docs] = tasks.seedLabels(["Docs"]);
      if (ada) tasks.assignees.push({ task_id: taskId, ref_id: ada, user_id: "any" });
      if (docs) tasks.taskLabels.push({ task_id: taskId, ref_id: docs, user_id: "any" });
      await page.goto("/");

      if (isPhone(page)) await page.getByRole("button", { name: "Open navigation" }).click();
      await sidebar(page).getByRole("button", { name: "Remove Ada Lee" }).click();
      if (isPhone(page)) await page.keyboard.press("Escape");
      await expect.poll(() => tasks.members.length).toBe(0);

      await openTask(page);
      await drawer(page).getByRole("button", { name: "Edit labels" }).click();
      const editor = page.getByRole("dialog", { name: "Edit labels" });
      await editor.getByRole("button", { name: "Delete Docs" }).click();
      await editor.getByRole("button", { name: "Delete label" }).click();
      await page.keyboard.press("Escape");
      await expect(editor).toBeHidden();
      await expect.poll(() => tasks.labels.length).toBe(0);

      const expected =
        schema === "0002"
          ? ["Removed the label Docs", "Unassigned Ada Lee", "Created the task"]
          : ["Removed a label", "Unassigned a team member", "Created the task"];
      await expect.poll(() => sentences(page)).toEqual(expected);
    });

    test("a description over 4000 characters stays in the field, unsent", async ({
      page,
      tasks,
    }) => {
      await page.goto("/");
      await openTask(page);
      await description(page).fill("x".repeat(4001));
      await expect(description(page)).toHaveAccessibleDescription(TOO_LONG);
      await drawer(page).getByRole("textbox", { name: "Title" }).focus();
      await expect(description(page)).toHaveValue("x".repeat(4001));

      await description(page).fill("x".repeat(4000));
      await expect(description(page)).not.toHaveAttribute("aria-invalid");
      await drawer(page).getByRole("textbox", { name: "Title" }).focus();
      await expect.poll(() => tasks.rows[0]?.description?.length).toBe(4000);
      expect(tasks.writes.filter((w) => w.startsWith("PATCH"))).toHaveLength(1);
    });

    test("a description saved before the cap shows in full, and its task still saves", async ({
      page,
      tasks,
    }) => {
      const long = "y".repeat(5000);
      tasks.seed([{ title: "Long brief", status: "todo", position: 2000, description: long }]);
      await page.goto("/");
      await openTask(page, "Long brief");
      const dialog = page.getByRole("dialog", { name: /Long brief/ });
      const field = dialog.getByRole("textbox", { name: "Description" });
      await expect(field).toHaveValue(long);
      await expect(field).not.toHaveAttribute("aria-invalid");

      await dialog.getByRole("textbox", { name: "Title" }).fill("Long brief, kept");
      await page.keyboard.press("Enter");
      await dialog.getByRole("button", { name: "Status: To Do" }).click();
      await page.getByRole("menuitemradio", { name: "In Progress" }).click();
      await expect
        .poll(() => [tasks.rows[1]?.title, tasks.rows[1]?.status, tasks.rows[1]?.description])
        .toEqual(["Long brief, kept", "in_progress", long]);

      await field.fill("y".repeat(4500));
      await expect(field).toHaveAccessibleDescription(TOO_LONG);
      await dialog.getByRole("textbox", { name: "Title" }).focus();
      await expect(field).toHaveValue("y".repeat(4500));
      expect(tasks.rows[1]?.description).toBe(long);
    });

    test("every subtask and comment write sends only the columns the database grants", async ({
      page,
      tasks,
    }) => {
      await page.goto("/");
      await openTask(page);
      const add = drawer(page).getByRole("textbox", { name: "New subtask" });
      for (const name of ["Outline", "Edit"]) {
        await add.fill(name);
        await page.keyboard.press("Enter");
      }
      const outline = drawer(page).getByRole("checkbox", { name: "Outline" });
      await outline.click();
      await expect(outline).toBeChecked();
      const handle = drawer(page).getByRole("button", { name: "Reorder Edit" });
      await handle.focus();
      await page.keyboard.press("Space");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Space");
      await drawer(page).getByRole("button", { name: "Remove Edit" }).click();
      const composer = drawer(page).getByRole("textbox", { name: "Comment" });
      await composer.fill("On it");
      await drawer(page).getByRole("button", { name: "Send" }).click();
      await expect(composer).toHaveValue("");
      await expect(drawer(page).getByRole("region", { name: "Comments" })).toContainText("On it");
      await expect.poll(() => tasks.comments.length).toBe(1);
      await expect.poll(() => tasks.subtasks.map((row) => row.title)).toEqual(["Outline"]);
      await closeTask(page);
      // The fixture also fails any test whose write the grants refused.
      expect(tasks.refusedColumns).toEqual([]);
    });
  });
}
