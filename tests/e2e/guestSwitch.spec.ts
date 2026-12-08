import type { Page, Request } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { STORAGE_KEY, expect, guestOfToken, test } from "./fixtures.ts";

const MARK = "playbook:session-ended";
const OLD_TITLE = "Draft release notes";
const OTHER_TITLE = DEMO_TASKS[0]?.title ?? "";
const MARKER = "playbookOldPage";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const boardHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Board" });
const signInHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Sign in to Playbook" });
const control = (page: Page) => page.getByRole("button", { name: /Start a new guest session/ });
const confirmation = (page: Page) =>
  page.getByRole("alertdialog", { name: "Start a new guest session?" });
const board = (page: Page) => page.getByRole("region", { name: "Board" });
const cardTitle = (page: Page, title: string) =>
  board(page)
    .getByRole("article", { name: title })
    .getByRole("button", { name: title, exact: true });
const drawer = (page: Page) => page.getByRole("dialog");

async function openControl(page: Page) {
  if (isPhone(page)) await page.getByRole("button", { name: "Open navigation" }).click();
  await control(page).click();
  await expect(confirmation(page)).toBeVisible();
}

async function startNewSession(page: Page) {
  await openControl(page);
  await confirmation(page).getByRole("button", { name: "Start new session" }).click();
  await expect(signInHeading(page)).toBeVisible();
}

async function setPriority(page: Page, name: string) {
  await drawer(page)
    .getByRole("radiogroup", { name: "Priority" })
    .getByRole("radio", { name })
    .click();
}

async function closeDrawer(page: Page) {
  await drawer(page).getByRole("button", { name: "Close task" }).click();
  await expect(drawer(page)).toBeHidden();
}

const session = (page: Page) =>
  page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as { access_token: string; user: { id: string } }) : null;
  }, STORAGE_KEY);

const storageKeys = (page: Page) =>
  page.evaluate(() =>
    Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? "").sort(),
  );

/** The guests named by this page's REST requests from now on. */
function restGuests(page: Page): (string | null)[] {
  const seen: (string | null)[] = [];
  page.on("request", (request: Request) => {
    if (new URL(request.url()).pathname.startsWith("/rest/v1/")) {
      seen.push(guestOfToken(request.headers().authorization));
    }
  });
  return seen;
}

test.beforeEach(({ tasks }) => {
  tasks.seed(DEMO_TASKS);
});

test("Cancel and Escape leave the session as it was, with focus back on the control", async ({
  page,
  auth,
}) => {
  await page.goto("/");
  await expect(cardTitle(page, OLD_TITLE)).toBeVisible();

  await openControl(page);
  await expect(confirmation(page)).toContainText(
    "This board and any changes still saving will be gone, and it can't be opened again.",
  );
  const cancel = confirmation(page).getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeFocused();
  // Tab stays inside the dialog, wrapping both ways.
  await page.keyboard.press("Tab");
  await expect(confirmation(page).getByRole("button", { name: "Start new session" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(confirmation(page).getByRole("button", { name: "Start new session" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirmation(page)).toBeHidden();
  await expect(control(page)).toBeFocused();

  await control(page).click();
  await confirmation(page).getByRole("button", { name: "Cancel" }).click();
  await expect(confirmation(page)).toBeHidden();
  await expect(control(page)).toBeFocused();

  if (isPhone(page)) {
    // The first Escape closed only the dialog; a second one, from the control, closes the drawer.
    await expect(page.getByRole("complementary", { name: "Sidebar" })).not.toHaveAttribute("inert");
    await page.keyboard.press("Escape");
  }
  await expect(cardTitle(page, OLD_TITLE)).toBeVisible();
  expect(auth.logouts).toEqual([]);
});

test("confirming signs out, forgets everything of the guest, and the new guest starts empty", async ({
  page,
  auth,
  tasks,
}) => {
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void dialog.dismiss();
  });
  await page.goto("/");
  await cardTitle(page, OLD_TITLE).click();
  tasks.failNextWrite();
  await setPriority(page, "High");
  await expect(drawer(page).getByRole("alert")).toContainText("Could not save the change");
  await closeDrawer(page);
  const old = await session(page);
  await page.evaluate(
    ([guest, marker]) => {
      localStorage.setItem(`playbook:demo-tasks:${guest}`, "[]");
      localStorage.setItem(`playbook:insights-order:${guest}`, "[]");
      Reflect.set(window, marker, true);
    },
    [old?.user.id ?? "", MARKER] as const,
  );

  await startNewSession(page);

  expect(auth.logouts).toEqual([old?.user.id]);
  expect(await page.evaluate((marker) => Reflect.has(window, marker), MARKER)).toBe(false);
  expect(await storageKeys(page)).toEqual([MARK]);
  const logout = auth.requests.findIndex((request) => request.includes("/auth/v1/logout"));
  const afterLogout = auth.requests.slice(logout + 1);
  expect(afterLogout.filter((request) => request.includes(old?.access_token ?? "-"))).toEqual([]);
  await expect(page.locator("body")).not.toContainText("Could not save");

  await page.getByRole("button", { name: "Continue as guest" }).click();

  await expect(boardHeading(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Load sample board" })).toBeVisible();
  await expect(page.getByText(OLD_TITLE)).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("Could not save");
  expect(auth.signups).toBe(2);
  expect((await session(page))?.user.id).not.toBe(old?.user.id);
  expect(await storageKeys(page)).not.toContain(MARK);
  expect(dialogs).toEqual([]);
});

test("Back after the switch never shows the old board", async ({ page }) => {
  await page.goto("/");
  await expect(cardTitle(page, OLD_TITLE)).toBeVisible();
  if (isPhone(page)) await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Insights" }).click();
  if (isPhone(page)) await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Board", exact: true }).click();
  await expect(cardTitle(page, OLD_TITLE)).toBeVisible();

  await startNewSession(page);
  await page.goBack();

  await expect(signInHeading(page)).toBeVisible();
  await expect(page.getByText(OLD_TITLE)).toHaveCount(0);

  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page.getByRole("button", { name: "Load sample board" })).toBeVisible();
  await page.goBack();
  await expect(boardHeading(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Load sample board" })).toBeVisible();
  await expect(page.getByText(OLD_TITLE)).toHaveCount(0);
});

test("a write queued behind one still sending is never sent, under any guest", async ({
  page,
  tasks,
}) => {
  await page.goto("/");
  await cardTitle(page, OLD_TITLE).click();
  tasks.stallNextWrite();
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PATCH")
      sent.push(guestOfToken(request.headers().authorization) ?? "none");
  });
  await setPriority(page, "High");
  await setPriority(page, "Urgent");
  await expect.poll(() => sent.length).toBe(1);
  await closeDrawer(page);

  await startNewSession(page);
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page.getByRole("button", { name: "Load sample board" })).toBeVisible();

  expect(sent).toHaveLength(1);
  expect(tasks.writes).toEqual([]);
  expect(tasks.rows.find((row) => row.title === OLD_TITLE)?.priority).toBe("low");
});

test("a delete waiting on Undo is dropped, not sent", async ({ page, tasks }) => {
  await page.goto("/");
  await cardTitle(page, OLD_TITLE).click();
  await drawer(page).getByRole("button", { name: "Delete task" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  // Until the drawer has closed, its focus trap holds the keyboard; then it hands focus to the board.
  await expect(drawer(page)).toBeHidden();

  // On a phone the toast covers the foot of the drawer while it shows: the keyboard reaches it.
  if (isPhone(page)) await page.getByRole("button", { name: "Open navigation" }).click();
  await control(page).focus();
  await page.keyboard.press("Enter");
  await expect(confirmation(page)).toBeVisible();
  await confirmation(page).getByRole("button", { name: "Start new session" }).focus();
  await page.keyboard.press("Enter");
  await expect(signInHeading(page)).toBeVisible();

  expect(tasks.writes).toEqual([]);
  expect(tasks.rows.map((row) => row.title)).toContain(OLD_TITLE);
});

test("the confirmation keeps focus when a drawer closing behind it hands focus back", async ({
  page,
}) => {
  test.skip(
    isPhone(page),
    "on a phone the closing drawer lies over the sidebar, so the control can't be pressed until it has gone",
  );
  await page.goto("/");
  await cardTitle(page, OLD_TITLE).click();
  await expect(drawer(page)).toBeVisible();
  // The drawer's close is stretched so the click surely lands while it is closing; it is then
  // finished at once, as soon as the confirmation holds focus, which is the order a quick click
  // gets at normal speed.
  await page.addStyleTag({
    content: '[role="dialog"][data-ending-style] { transition-duration: 600s !important; }',
  });
  await drawer(page).getByRole("button", { name: "Delete task" }).click();

  await control(page).click();
  const cancel = confirmation(page).getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeFocused();
  await page.evaluate(() => {
    const closing = document.querySelector('[role="dialog"]');
    for (const animation of closing?.getAnimations() ?? []) animation.finish();
  });
  await expect(page.locator('[role="dialog"]')).toHaveCount(0);

  await expect(cancel).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(confirmation(page)).toBeHidden();
  await expect(control(page)).toBeFocused();
  await expect(page.locator('[role="dialog"]')).toHaveCount(0);
});

test("the command menu opened over the confirmation keeps focus, then hands it back", async ({
  page,
}) => {
  await page.goto("/");
  await expect(cardTitle(page, OLD_TITLE)).toBeVisible();
  await openControl(page);
  const cancel = confirmation(page).getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeFocused();

  await page.keyboard.press("ControlOrMeta+k");
  const search = page
    .getByRole("dialog", { name: "Command menu" })
    .getByRole("combobox", { name: "Search tasks or run a command" });
  await expect(search).toBeFocused();
  await page.keyboard.type("dra");
  await expect(search).toHaveValue("dra");
  await expect(search).toBeFocused();

  // The menu's first Escape clears the search, the next one closes it.
  await page.keyboard.press("Escape");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Command menu" })).toBeHidden();
  await expect(confirmation(page)).toBeVisible();
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirmation(page)).toBeHidden();
  await expect(control(page)).toBeFocused();
});

test("the other tab leaves the old board, and never writes as the new guest", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(cardTitle(page, OTHER_TITLE)).toBeVisible();
  const other = await context.newPage();
  await other.goto("/");
  await expect(cardTitle(other, OTHER_TITLE)).toBeVisible();

  await startNewSession(page);

  const card = other.getByRole("alert");
  await expect(card).toContainText("This guest session was ended in another tab.");
  await expect(other.getByText(OTHER_TITLE)).toHaveCount(0);
  const sent = restGuests(other);

  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(boardHeading(page)).toBeVisible();
  // Arriving from Sign in, the board's main area takes focus, so the new page is read.
  await expect(page.locator("main#main")).toBeFocused();
  const newGuest = (await session(page))?.user.id;
  await expect(card).toBeVisible();
  expect(sent).toEqual([]);

  await other.getByRole("button", { name: "Continue" }).click();
  await expect(other.getByRole("button", { name: "Load sample board" })).toBeVisible();
  // Continue loads the page afresh: the browser reads it, and the first Tab is the skip link.
  if (!isPhone(other)) {
    await other.keyboard.press("Tab");
    await expect(other.getByRole("link", { name: "Skip to content" })).toBeFocused();
  }
  expect((await session(other))?.user.id).toBe(newGuest);
  await expect(other.getByText(OTHER_TITLE)).toHaveCount(0);
});

test("a write the other tab was still sending fails quietly behind its card", async ({
  page,
  context,
  tasks,
}) => {
  const dialogs: string[] = [];
  await page.goto("/");
  await expect(cardTitle(page, OLD_TITLE)).toBeVisible();
  const other = await context.newPage();
  other.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void dialog.dismiss();
  });
  await other.goto("/");
  await cardTitle(other, OLD_TITLE).click();
  const hold = tasks.holdNextWrite();
  const sent = other.waitForRequest((request) => request.method() === "PATCH");
  await setPriority(other, "High");
  await sent;

  await startNewSession(page);
  const card = other.getByRole("alert");
  await expect(card).toContainText("Changes still saving in this tab may not have been saved.");
  const answered = other.waitForResponse((response) => response.request().method() === "PATCH");
  tasks.failNextWrite();
  hold.release();
  expect((await answered).status()).toBe(500);

  await expect(card).toBeVisible();
  await expect(other.locator("body")).not.toContainText("Could not save");
  await expect(other.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await other.getByRole("button", { name: "Continue" }).click();
  await expect(signInHeading(other)).toBeVisible();
  expect(dialogs).toEqual([]);
  expect(tasks.rows.find((row) => row.title === OLD_TITLE)?.priority).toBe("low");
});
