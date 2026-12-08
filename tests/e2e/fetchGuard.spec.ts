import type { Page, Request } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { STORAGE_KEY, expect, fakeSession, guestOfToken, test } from "./fixtures.ts";

const MARK = "playbook:session-ended";
const OLD_TITLE = "Draft release notes";
const EXPIRED_COPY = "Your session has expired. Reload the page, then retry.";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const board = (page: Page) => page.getByRole("region", { name: "Board" });
const cardTitle = (page: Page, title: string) =>
  board(page)
    .getByRole("article", { name: title })
    .getByRole("button", { name: title, exact: true });
const drawer = (page: Page) => page.getByRole("dialog");
const signInHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Sign in to Playbook" });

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

/** Ends the guest session from `page`'s sidebar; the page lands on Sign in. */
async function startNewSession(page: Page) {
  if (isPhone(page)) await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: /Start a new guest session/ }).click();
  await page
    .getByRole("alertdialog", { name: "Start a new guest session?" })
    .getByRole("button", { name: "Start new session" })
    .click();
  await expect(signInHeading(page)).toBeVisible();
}

const storedGuest = (page: Page) =>
  page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as { user: { id: string } }).user.id : null;
  }, STORAGE_KEY);

/** The guests named by this page's REST requests from now on (null for no guest). */
function restGuests(page: Page): (string | null)[] {
  const seen: (string | null)[] = [];
  page.on("request", (request: Request) => {
    if (new URL(request.url()).pathname.startsWith("/rest/v1/")) {
      seen.push(guestOfToken(request.headers().authorization));
    }
  });
  return seen;
}

/**
 * Stands in for a tab the browser froze: it hears neither the mark nor supabase-js's news of
 * another guest, so whatever it does next runs before it learns anything. The guard alone stands
 * between it and the next guest.
 */
async function deafen(page: Page) {
  await page.addInitScript((mark) => {
    Reflect.deleteProperty(window, "BroadcastChannel");
    window.addEventListener(
      "storage",
      (event) => {
        if (event.key === mark) event.stopImmediatePropagation();
      },
      true,
    );
  }, MARK);
}

test.beforeEach(({ tasks }) => {
  tasks.seed(DEMO_TASKS);
});

test("a tab that hears nothing of a new guest never writes as them", async ({
  page,
  context,
  tasks,
}) => {
  await page.goto("/");
  await expect(cardTitle(page, OLD_TITLE)).toBeVisible();
  const other = await context.newPage();
  await deafen(other);
  await other.goto("/");
  const oldGuest = await storedGuest(other);
  const sentByOther = restGuests(other);

  // A save is on the wire, and a new task is queued behind it.
  await cardTitle(other, OLD_TITLE).click();
  const hold = tasks.holdNextWrite();
  const patch = other.waitForRequest((request) => request.method() === "PATCH");
  await setPriority(other, "High");
  await patch;
  await closeDrawer(other);
  await board(other).getByRole("button", { name: "Add task to To Do" }).click();
  await closeDrawer(other);

  await startNewSession(page);
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page.getByRole("button", { name: "Load sample board" })).toBeVisible();
  const newGuest = await storedGuest(page);
  expect(newGuest).not.toBe(oldGuest);

  hold.release();

  const card = other.getByRole("alert");
  await expect(card).toContainText("This tab is no longer on the current guest session.");
  await expect(card).toContainText("Changes still saving in this tab may not have been saved.");
  await expect(other.locator("body")).not.toContainText("Could not");
  expect(sentByOther).toContain(oldGuest);
  expect(sentByOther.filter((guest) => guest !== oldGuest)).toEqual([]);
  expect(tasks.rows.filter((row) => row.user_id === newGuest)).toEqual([]);
  expect(tasks.rows.filter((row) => row.title === "Untitled task")).toEqual([]);
});

test("a tab that missed the end leaves on its next request, sending nothing", async ({
  page,
  context,
  tasks,
}) => {
  await page.goto("/");
  await expect(cardTitle(page, OLD_TITLE)).toBeVisible();
  const other = await context.newPage();
  await deafen(other);
  await other.goto("/");
  await expect(cardTitle(other, OLD_TITLE)).toBeVisible();

  await startNewSession(page);
  const sentByOther = restGuests(other);
  await cardTitle(other, OLD_TITLE).click();

  const card = other.getByRole("alert");
  await expect(card).toContainText("This guest session was ended in another tab.");
  expect(sentByOther).toEqual([]);
  expect(tasks.writes).toEqual([]);
  await expect(other.locator("body")).not.toContainText("Could not");
});

test("a token refreshed mid-session keeps saving as the same guest", async ({
  page,
  auth,
  tasks,
}) => {
  let skew = 0;
  auth.lifetime = 120;
  auth.clock = () => Date.now() / 1000 + skew;
  await page.clock.install();
  await page.goto("/");
  await expect(cardTitle(page, OLD_TITLE)).toBeVisible();
  const guest = await storedGuest(page);
  const sent = restGuests(page);

  // Inside the last 90 seconds of the token, supabase-js refreshes it before the next request.
  skew = 60;
  await page.clock.fastForward(60_000);
  await cardTitle(page, OLD_TITLE).click();
  await setPriority(page, "High");

  await expect.poll(() => tasks.rows.find((row) => row.title === OLD_TITLE)?.priority).toBe("high");
  expect(auth.refreshes).toBeGreaterThan(0);
  expect(await storedGuest(page)).toBe(guest);
  expect(sent.length).toBeGreaterThan(0);
  expect(new Set(sent)).toEqual(new Set([guest]));
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a stored session the server rejects at launch is replaced by a new guest", async ({
  page,
  auth,
}) => {
  const expired = fakeSession("00000000-0000-4000-8000-0000000000e9", 60, Date.now() / 1000 - 3600);
  await page.addInitScript(
    ([key, value]) => {
      if (!sessionStorage.getItem("seeded")) {
        sessionStorage.setItem("seeded", "1");
        localStorage.setItem(key, value);
      }
    },
    [STORAGE_KEY, JSON.stringify(expired)] as const,
  );
  auth.refreshReply = "rejected";

  await page.goto("/");

  await expect(cardTitle(page, OLD_TITLE)).toBeVisible();
  expect(auth.refreshes).toBeGreaterThan(0);
  expect(auth.signups).toBe(1);
  const guest = await storedGuest(page);
  expect(guest).not.toBeNull();
  expect(guest).not.toBe(expired.user.id);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a session the server rejects mid-session says it expired, and sends nothing without a guest", async ({
  page,
  auth,
  tasks,
}) => {
  let skew = 0;
  auth.lifetime = 120;
  auth.clock = () => Date.now() / 1000 + skew;
  await page.clock.install();
  await page.goto("/");
  await expect(cardTitle(page, OLD_TITLE)).toBeVisible();
  auth.refreshReply = "rejected";

  // Past the token's life: the refresh is rejected and supabase-js drops the session.
  skew = 180;
  await page.clock.fastForward(180_000);
  await expect.poll(() => auth.refreshes).toBeGreaterThan(0);
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY))
    .toBeNull();
  await cardTitle(page, OLD_TITLE).click();
  await setPriority(page, "High");

  await expect(drawer(page)).toContainText(`Could not save the change. ${EXPIRED_COPY}`);
  expect(tasks.unauthenticated).toEqual([]);
  expect(tasks.rows.find((row) => row.title === OLD_TITLE)?.priority).toBe("low");
  // The tab stays on its board: nothing was ended, and another guest is not stored.
  await expect(drawer(page)).toBeVisible();
  await expect(page.getByText(/^Guest session (ended|changed)$/)).toHaveCount(0);
});

test("a Retry whose read is refused once another guest took over leaves only the card", async ({
  page,
  context,
  tasks,
}) => {
  await page.goto("/");
  await expect(cardTitle(page, OLD_TITLE)).toBeVisible();
  const other = await context.newPage();
  await deafen(other);
  await other.goto("/");
  await cardTitle(other, OLD_TITLE).click();
  tasks.failNextWrite();
  await drawer(other).getByRole("textbox", { name: "Title" }).fill("Release notes, second pass");
  await other.keyboard.press("Enter");
  const failure = drawer(other).getByRole("alert");
  await expect(failure).toHaveText(/Could not save the change\./);

  await startNewSession(page);
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page.getByRole("button", { name: "Load sample board" })).toBeVisible();
  const sentByOther = restGuests(other);

  // The Retry reads the task first; the guard refuses that read as another guest's, so it leaves.
  await failure.getByRole("button", { name: "Retry" }).click();

  await expect(other.getByRole("alert")).toContainText(
    "This tab is no longer on the current guest session.",
  );
  // Long enough for the refused read's answer to reach the page.
  await other.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
  // Checked once, not retried: a toast would go by itself after a few seconds.
  expect(await other.locator("body").innerText()).not.toContain("Could not");
  expect(await other.getByRole("button", { name: "Retry" }).count()).toBe(0);
  expect(sentByOther).toEqual([]);
  expect(tasks.rows.find((row) => row.title === OLD_TITLE)).toBeDefined();
});
