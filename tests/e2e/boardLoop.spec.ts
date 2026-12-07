import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const COLUMNS = ["To Do", "In Progress", "In Review", "Done"];

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const column = (page: Page, name: string) =>
  board(page).getByRole("region", { name: new RegExp(`^${name}, \\d+ tasks?$`) });
const card = (page: Page, title: string) => board(page).getByRole("article", { name: title });
const OPEN_TASK = /\?task=[0-9a-f-]{36}$/;

/** With a mouse, a card's arrows show once the pointer is over the card, as for a person. */
async function clickArrow(page: Page, title: string, name: string) {
  await card(page, title).hover();
  await page.getByRole("button", { name }).click();
}

test("a first visit shows the skeleton, then four empty columns", async ({ page, tasks }) => {
  const load = tasks.holdNextLoad();
  await page.goto("/");
  await expect(page.locator("[data-skeleton-column]").first()).toBeVisible();

  load.release();
  for (const name of COLUMNS) {
    await expect(board(page).getByRole("region", { name: `${name}, 0 tasks` })).toBeVisible();
  }
});

test("New task shows an untitled task at once, then its key once saved", async ({
  page,
  tasks,
}) => {
  await page.goto("/");
  await expect(column(page, "To Do")).toBeVisible();
  const save = tasks.holdNextWrite();

  await page.getByRole("button", { name: "New task" }).click();

  const created = column(page, "To Do").getByRole("article", { name: "Untitled task" });
  await expect(created).toBeVisible();
  await expect(created).toContainText("Key pending");
  await expect(page).toHaveURL(OPEN_TASK);

  save.release();
  await expect(created).toContainText("PB-1");
  await page.reload();
  await expect(column(page, "To Do").getByRole("article", { name: "Untitled task" })).toBeVisible();
});

test("a column's + creates in that column and opens it; Back closes it", async ({ page }) => {
  await page.goto("/");
  await expect(column(page, "To Do")).toBeVisible();

  await board(page).getByRole("button", { name: "Add task to In Review" }).click();

  await expect(
    column(page, "In Review").getByRole("article", { name: "Untitled task" }),
  ).toBeVisible();
  await expect(page).toHaveURL(OPEN_TASK);
  await page.goBack();
  await expect(page).not.toHaveURL(/\?task=/);
  await expect(
    column(page, "In Review").getByRole("article", { name: "Untitled task" }),
  ).toBeVisible();
});

test("opening a card puts it in the URL, and Back closes it", async ({ page, tasks }) => {
  tasks.seed([{ title: "Review the roadmap", status: "todo", position: 1000 }]);
  await page.goto("/");
  const title = card(page, "Review the roadmap").getByRole("button", {
    name: "Review the roadmap",
    exact: true,
  });

  await title.click();
  const id = tasks.rows[0]?.id ?? "missing";
  await expect(page).toHaveURL(new RegExp(`\\?task=${id}$`));
  await page.goBack();
  await expect(page).not.toHaveURL(/\?task=/);
});

test("a failed move puts the card back, and Retry saves it", async ({ page, tasks }) => {
  tasks.seed([{ title: "Ship the beta", status: "todo", position: 1000 }]);
  await page.goto("/");
  await expect(card(page, "Ship the beta")).toBeVisible();
  tasks.failNextWrite();

  await clickArrow(page, "Ship the beta", "Move Ship the beta right to In Progress");

  const alert = page.getByRole("alert");
  await expect(alert).toHaveText(/Could not save the move\./);
  await expect(column(page, "To Do").getByRole("article", { name: "Ship the beta" })).toBeVisible();
  expect(tasks.rows[0]?.status).toBe("todo");

  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(
    column(page, "In Progress").getByRole("article", { name: "Ship the beta" }),
  ).toBeVisible();
  await expect.poll(() => tasks.rows[0]?.status).toBe("in_progress");
  await page.reload();
  await expect(
    column(page, "In Progress").getByRole("article", { name: "Ship the beta" }),
  ).toBeVisible();
});

test("a failed load shows the error card, and Reload recovers", async ({ page, tasks }) => {
  tasks.seed([{ title: "Ship the beta", status: "todo", position: 1000 }]);
  // The first read and its one automatic retry.
  tasks.failLoads(2);
  await page.goto("/");

  const alert = board(page).getByRole("alert");
  await expect(alert).toHaveText(/Could not load your board\. Reload to try again\./);
  await alert.getByRole("button", { name: "Reload" }).click();

  await expect(card(page, "Ship the beta")).toBeVisible();
});

test("no board request leaves before the guest session exists", async ({ page, auth }) => {
  await page.goto("/");
  await expect(column(page, "To Do")).toBeVisible();

  const signup = auth.requests.findIndex((r) => r.includes("/auth/v1/signup"));
  const firstRead = auth.requests.findIndex((r) => r.includes("/rest/v1/"));
  expect(signup).toBeGreaterThanOrEqual(0);
  expect(firstRead).toBeGreaterThan(signup);
});

test("two quick moves of one card reach the server in order", async ({ page, tasks }) => {
  tasks.seed([{ title: "Ship the beta", status: "todo", position: 1000 }]);
  await page.goto("/");
  await expect(card(page, "Ship the beta")).toBeVisible();
  const first = tasks.holdNextWrite();

  await clickArrow(page, "Ship the beta", "Move Ship the beta right to In Progress");
  await clickArrow(page, "Ship the beta", "Move Ship the beta right to In Review");
  await expect(
    column(page, "In Review").getByRole("article", { name: "Ship the beta" }),
  ).toBeVisible();

  first.release();
  await expect.poll(() => tasks.writes.length).toBe(2);
  expect(tasks.rows[0]?.status).toBe("in_review");
});
