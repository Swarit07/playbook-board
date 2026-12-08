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
