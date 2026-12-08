import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const TITLE = "Draft release notes";
const OURS = "Release notes, second pass";
const THEIRS = "Release notes for the launch";

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const cardTitle = (page: Page, title: string) =>
  board(page)
    .getByRole("article", { name: title })
    .getByRole("button", { name: title, exact: true });
const drawer = (page: Page) => page.getByRole("dialog");
const titleField = (page: Page) => drawer(page).getByRole("textbox", { name: "Title" });

async function rename(page: Page, title: string) {
  await titleField(page).fill(title);
  await page.keyboard.press("Enter");
}

test.beforeEach(({ tasks }) => {
  tasks.seed([{ title: TITLE, status: "todo", position: 1000 }]);
});

test("a Retry after another tab changed the title keeps their title and says so", async ({
  page,
  context,
  tasks,
}) => {
  await page.goto("/");
  await cardTitle(page, TITLE).click();
  tasks.failNextWrite();
  await rename(page, OURS);
  const alert = drawer(page).getByRole("alert");
  await expect(alert).toHaveText(/Could not save the change\. Retry in a moment\./);

  const other = await context.newPage();
  await other.goto("/");
  await cardTitle(other, TITLE).click();
  await rename(other, THEIRS);
  await expect.poll(() => tasks.rows[0]?.title).toBe(THEIRS);
  const writes = tasks.writes.length;

  const urls: string[] = [];
  page.on("request", (request) => urls.push(request.url()));
  await alert.getByRole("button", { name: "Retry" }).click();

  await expect(alert).toHaveText("This was changed elsewhere, so your change was not saved.");
  await expect(alert.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await expect(titleField(page)).toHaveValue(THEIRS);
  expect(tasks.rows[0]?.title).toBe(THEIRS);
  expect(tasks.writes.slice(writes)).toEqual([]);
  // One read, by id: nothing typed in the field goes into a URL.
  expect(urls.filter((url) => url.includes("/rest/v1/tasks"))).toHaveLength(1);
  for (const url of urls) {
    expect(decodeURIComponent(url)).not.toContain("second pass");
    expect(decodeURIComponent(url)).not.toContain("launch");
  }
});

test("a Retry with nothing changed elsewhere saves the title", async ({ page, tasks }) => {
  await page.goto("/");
  await cardTitle(page, TITLE).click();
  tasks.failNextWrite();
  await rename(page, OURS);
  const alert = drawer(page).getByRole("alert");
  await expect(alert).toHaveText(/Could not save the change\. Retry in a moment\./);

  await alert.getByRole("button", { name: "Retry" }).click();

  await expect.poll(() => tasks.rows[0]?.title).toBe(OURS);
  await expect(alert).toBeHidden();
  await expect(titleField(page)).toHaveValue(OURS);
});

test("a Retry after two quick edits that both failed saves the last one", async ({
  page,
  tasks,
}) => {
  await page.goto("/");
  await cardTitle(page, TITLE).click();
  const priority = drawer(page).getByRole("radiogroup", { name: "Priority" });
  await expect(priority.getByRole("radio", { name: "Medium" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  // The first save is held, so the second edit starts from its unsaved value; then both fail.
  const hold = tasks.holdNextWrite();
  tasks.failNextWrite(503, 2);
  await priority.getByRole("radio", { name: "High" }).click();
  await priority.getByRole("radio", { name: "Low" }).click();
  hold.release();
  const alert = drawer(page).getByRole("alert");
  await expect(alert).toHaveText(/Could not save the change\. Retry in a moment\./);
  expect(tasks.rows[0]?.priority).toBe("normal");

  await alert.getByRole("button", { name: "Retry" }).click();

  await expect.poll(() => tasks.rows[0]?.priority).toBe("low");
  await expect(alert).toBeHidden();
  await expect(priority.getByRole("radio", { name: "Low" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.locator("body")).not.toContainText("changed elsewhere");
});

test("a Retry after a quick edit that saved and one that failed keeps another tab's revert", async ({
  page,
  context,
  tasks,
}) => {
  await page.goto("/");
  await cardTitle(page, TITLE).click();
  const priority = drawer(page).getByRole("radiogroup", { name: "Priority" });
  await expect(priority.getByRole("radio", { name: "Medium" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  // The first save is held, so the second edit starts from its unsaved value; the first then
  // saves and the second fails.
  const hold = tasks.holdNextWrite();
  tasks.failNextWrite(503, 1, 1);
  await priority.getByRole("radio", { name: "High" }).click();
  await priority.getByRole("radio", { name: "Low" }).click();
  hold.release();
  const alert = drawer(page).getByRole("alert");
  await expect(alert).toHaveText(/Could not save the change\. Retry in a moment\./);
  expect(tasks.rows[0]?.priority).toBe("high");

  // Another tab puts it back to Medium, the value from before the edit that saved.
  const other = await context.newPage();
  await other.goto("/");
  await cardTitle(other, TITLE).click();
  await drawer(other)
    .getByRole("radiogroup", { name: "Priority" })
    .getByRole("radio", { name: "Medium" })
    .click();
  await expect.poll(() => tasks.rows[0]?.priority).toBe("normal");
  const writes = tasks.writes.length;

  await alert.getByRole("button", { name: "Retry" }).click();

  await expect(alert).toHaveText("This was changed elsewhere, so your change was not saved.");
  await expect(priority.getByRole("radio", { name: "Medium" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(tasks.rows[0]?.priority).toBe("normal");
  expect(tasks.writes.slice(writes)).toEqual([]);
});
