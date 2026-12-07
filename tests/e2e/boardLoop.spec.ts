import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const COLUMNS = ["To Do", "In Progress", "In Review", "Done"];

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const column = (page: Page, name: string) =>
  board(page).getByRole("region", { name: new RegExp(`^${name}, \\d+ tasks?$`) });
const emptyBoard = (page: Page) => page.getByRole("heading", { name: "Your board is empty" });
const card = (page: Page, title: string) => board(page).getByRole("article", { name: title });
const OPEN_TASK = /\?task=[0-9a-f-]{36}$/;
/** What the fake answers on every failure. Only fixed copy may reach the page. */
const RAW_SERVER_TEXT = "raw server text";
/** Just past the app's 15 second deadline for a task write. */
const PAST_WRITE_DEADLINE_MS = 15_500;

/** Whether the page would ask before being left right now, without leaving it. */
function wouldAskBeforeLeaving(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

/** With a mouse, a card's arrows show once the pointer is over the card, as for a person. */
async function clickArrow(page: Page, title: string, name: string) {
  // In the middle of the window the card is clear of the sticky top bar and of any toast along
  // the bottom, so the pointer really lands on it and its arrows can be pressed.
  await card(page, title).evaluate((element) => {
    element.scrollIntoView({ block: "center", behavior: "instant" });
  });
  await card(page, title).hover();
  await page.getByRole("button", { name }).click();
}

test("a first visit shows the skeleton, then the empty board", async ({ page, tasks }) => {
  const load = tasks.holdNextLoad();
  await page.goto("/");
  await expect(page.locator("[data-skeleton-column]").first()).toBeVisible();

  load.release();
  await expect(emptyBoard(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add your first task" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Load sample board" })).toBeVisible();
  await expect(page.getByText("Demo data")).toHaveCount(0);
});

test("a board with tasks shows all four columns", async ({ page, tasks }) => {
  tasks.seed([{ title: "Ship the beta", status: "todo", position: 1000 }]);
  await page.goto("/");
  for (const name of COLUMNS) await expect(column(page, name)).toBeVisible();
  await expect(emptyBoard(page)).toHaveCount(0);
});

test("New task shows an untitled task at once, then its key once saved", async ({
  page,
  tasks,
}) => {
  await page.goto("/");
  await expect(emptyBoard(page)).toBeVisible();
  const save = tasks.holdNextWrite();

  await page.getByRole("button", { name: "New task" }).click();

  // The new task opens in the drawer, which hides the board behind it until it closes.
  await expect(page).toHaveURL(OPEN_TASK);
  await page.getByRole("dialog").getByRole("button", { name: "Close task" }).click();
  const created = column(page, "To Do").getByRole("article", { name: "Untitled task" });
  await expect(created).toBeVisible();
  await expect(created).toContainText("Key pending");

  save.release();
  await expect(created).toContainText("PB-1");
  await page.reload();
  await expect(column(page, "To Do").getByRole("article", { name: "Untitled task" })).toBeVisible();
});

test("a column's + creates in that column and opens it; Back closes it", async ({
  page,
  tasks,
}) => {
  tasks.seed([{ title: "Ship the beta", status: "todo", position: 1000 }]);
  await page.goto("/");
  await expect(column(page, "To Do")).toBeVisible();

  await board(page).getByRole("button", { name: "Add task to In Review" }).click();

  await expect(page.getByRole("dialog", { name: "Untitled task" })).toBeVisible();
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
  await expect(page.locator("body")).not.toContainText(RAW_SERVER_TEXT);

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
  await expect(page.locator("body")).not.toContainText(RAW_SERVER_TEXT);
  await alert.getByRole("button", { name: "Reload" }).click();

  await expect(card(page, "Ship the beta")).toBeVisible();
});

test("no board request leaves before the guest session exists", async ({ page, auth }) => {
  await page.goto("/");
  await expect(emptyBoard(page)).toBeVisible();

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

test("a move that never gets an answer is abandoned, and the next move saves", async ({
  page,
  tasks,
}) => {
  tasks.seed([
    { title: "Ship the beta", status: "todo", position: 1000 },
    { title: "Write the notes", status: "todo", position: 2000 },
  ]);
  // The browser's clock runs as usual until fast-forwarded past the write deadline.
  await page.clock.install();
  await page.goto("/");
  await expect(card(page, "Ship the beta")).toBeVisible();
  tasks.stallNextWrite();

  await clickArrow(page, "Ship the beta", "Move Ship the beta right to In Progress");
  await expect(
    column(page, "In Progress").getByRole("article", { name: "Ship the beta" }),
  ).toBeVisible();
  await page.clock.fastForward(PAST_WRITE_DEADLINE_MS);

  await expect(page.getByRole("alert")).toHaveText(
    /Could not save the move\. Check your connection and retry\./,
  );
  await expect(column(page, "To Do").getByRole("article", { name: "Ship the beta" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(RAW_SERVER_TEXT);

  await clickArrow(page, "Write the notes", "Move Write the notes right to In Progress");
  await expect.poll(() => tasks.writes.length).toBe(1);
  expect(tasks.rows.map((row) => [row.title, row.status])).toEqual([
    ["Ship the beta", "todo"],
    ["Write the notes", "in_progress"],
  ]);
});

test("leaving while a move is unsaved asks first, and not once it is saved", async ({
  page,
  tasks,
}) => {
  tasks.seed([
    { title: "Ship the beta", status: "todo", position: 1000 },
    { title: "Write the notes", status: "todo", position: 2000 },
  ]);
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void dialog.accept();
  });
  await page.goto("/");
  await expect(card(page, "Ship the beta")).toBeVisible();

  await clickArrow(page, "Write the notes", "Move Write the notes right to In Progress");
  await expect.poll(() => tasks.writes.length).toBe(1);
  // The server has it once written; the page knows once the answer arrives.
  await expect.poll(() => wouldAskBeforeLeaving(page)).toBe(false);
  await page.reload();
  await expect(card(page, "Ship the beta")).toBeVisible();
  expect(dialogs).toEqual([]);

  tasks.stallNextWrite();
  await clickArrow(page, "Ship the beta", "Move Ship the beta right to In Progress");
  await expect(
    column(page, "In Progress").getByRole("article", { name: "Ship the beta" }),
  ).toBeVisible();
  await page.reload();

  expect(dialogs).toEqual(["beforeunload"]);
  // Leaving anyway loses the unsaved move: the server never had it.
  await expect(column(page, "To Do").getByRole("article", { name: "Ship the beta" })).toBeVisible();
});
