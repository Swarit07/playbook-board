import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const TITLE = "Draft release notes";
const UNSAVABLE = "This text has a character that can't be saved. Remove it, then try again.";

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const cardTitle = (page: Page, title: string) =>
  board(page)
    .getByRole("article", { name: title })
    .getByRole("button", { name: title, exact: true });
const titleField = (page: Page) => page.getByRole("dialog").getByRole("textbox", { name: "Title" });

test("a title the database cannot store is kept, unsent, with the reason at the field", async ({
  page,
  tasks,
}) => {
  tasks.seed([{ title: TITLE, status: "todo", position: 1000 }]);
  await page.goto("/");
  await cardTitle(page, TITLE).click();
  const writes = tasks.writes.length;

  await titleField(page).fill("Release\u0000notes");
  await page.keyboard.press("Enter");

  await expect(titleField(page)).toHaveAccessibleDescription(UNSAVABLE);
  await expect(titleField(page)).toHaveValue("Release\u0000notes");
  expect(tasks.writes.slice(writes)).toEqual([]);
  expect(tasks.rows[0]?.title).toBe(TITLE);

  // Taking the character out lets it save.
  await titleField(page).fill("Release notes");
  await page.keyboard.press("Enter");
  await expect.poll(() => tasks.rows[0]?.title).toBe("Release notes");
  await expect(titleField(page)).not.toHaveAccessibleDescription(UNSAVABLE);
});

test("a description the database cannot store is kept, unsent, with the reason under it", async ({
  page,
  tasks,
}) => {
  tasks.seed([{ title: TITLE, status: "todo", position: 1000 }]);
  await page.goto("/");
  await cardTitle(page, TITLE).click();
  const description = page.getByRole("dialog").getByRole("textbox", { name: "Description" });
  const writes = tasks.writes.length;

  await description.fill("Scope\u0000and risks");
  await titleField(page).focus();

  await expect(description).toHaveAccessibleDescription(UNSAVABLE);
  await expect(description).toHaveAttribute("aria-invalid", "true");
  await expect(description).toHaveValue("Scope\u0000and risks");
  expect(tasks.writes.slice(writes)).toEqual([]);

  await description.fill("Scope and risks");
  await titleField(page).focus();
  await expect.poll(() => tasks.rows[0]?.description).toBe("Scope and risks");
  await expect(description).not.toHaveAttribute("aria-invalid");
});

const sidebar = (page: Page) => page.getByRole("complementary", { name: "Sidebar" });

test("a member name the database cannot store is kept, unsent, with the reason at the field", async ({
  page,
  tasks,
}) => {
  await page.goto("/");
  if ((page.viewportSize()?.width ?? 0) < 768) {
    await page.getByRole("button", { name: "Open navigation" }).click();
  }
  const name = sidebar(page).getByRole("textbox", { name: "Name" });
  const writes = tasks.writes.length;

  // A lone surrogate, made in the page: a text field keeps it, and the database refuses it.
  await name.evaluate((input: HTMLInputElement) => {
    // The field's own setter, as typing does, so the page hears the change.
    Reflect.set(HTMLInputElement.prototype, "value", `Ada ${String.fromCharCode(0xd800)}`, input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await sidebar(page).getByRole("button", { name: "Add member" }).click();

  await expect(name).toHaveAccessibleDescription(UNSAVABLE);
  await expect(name).toHaveAttribute("aria-invalid", "true");
  expect(await name.inputValue()).toBe(`Ada ${String.fromCharCode(0xd800)}`);
  expect(tasks.writes.slice(writes)).toEqual([]);

  await name.fill("Ada Lee");
  await sidebar(page).getByRole("button", { name: "Add member" }).click();
  await expect(sidebar(page).getByRole("list", { name: "Team members" })).toContainText("Ada Lee");
});
