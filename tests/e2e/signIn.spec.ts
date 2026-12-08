import type { Page, Request } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { STORAGE_KEY, expect, guestOfToken, test } from "./fixtures.ts";

const MARK = "playbook:session-ended";
const OLD_TITLE = DEMO_TASKS[0]?.title ?? "";

const boardHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Board" });
const signInHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Sign in to Playbook" });
const start = (page: Page) => page.getByRole("button", { name: /^(Continue as guest|Retry)$/ });

const storedGuest = (page: Page) =>
  page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as { user: { id: string } }).user.id : null;
  }, STORAGE_KEY);

/**
 * What a deliberate end leaves in the browser: no stored session, and the mark. The control that
 * does it is covered by its own spec; these check what every page does with that state.
 */
async function endedHere(page: Page) {
  await page.evaluate(
    ([key, mark]) => {
      localStorage.removeItem(key);
      localStorage.setItem(mark, "1");
    },
    [STORAGE_KEY, MARK] as const,
  );
}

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

test("after a deliberate end, the board sends the browser to Sign in and creates no guest", async ({
  page,
  auth,
}) => {
  await page.goto("/");
  await expect(boardHeading(page)).toBeVisible();
  await endedHere(page);

  await page.goto("/");

  await expect(signInHeading(page)).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
  expect(auth.signups).toBe(1);
});

test("Continue as guest opens the new guest's empty board, and Back never shows the old one", async ({
  page,
  auth,
  tasks,
}) => {
  tasks.seed(DEMO_TASKS);
  await page.goto("/");
  await expect(page.getByText(OLD_TITLE).first()).toBeVisible();
  const oldGuest = await storedGuest(page);
  await endedHere(page);
  // A new history entry, so Back has the old board's entry to return to.
  await page.goto("/insights");
  await expect(signInHeading(page)).toBeVisible();

  await start(page).click();

  await expect(boardHeading(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Load sample board" })).toBeVisible();
  await expect(page.getByText(OLD_TITLE)).toHaveCount(0);
  expect(auth.signups).toBe(2);
  expect(await storedGuest(page)).not.toBe(oldGuest);
  expect(await page.evaluate((mark) => localStorage.getItem(mark), MARK)).toBeNull();

  await page.goBack();
  await expect(boardHeading(page)).toBeVisible();
  await expect(page.getByText(OLD_TITLE)).toHaveCount(0);
});

test("Sign in with a live session goes to the board", async ({ page, auth }) => {
  await page.goto("/");
  await expect(boardHeading(page)).toBeVisible();

  await page.goto("/sign-in");

  await expect(boardHeading(page)).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  expect(auth.signups).toBe(1);
});

test("Sign in shows it is working until the guest starts", async ({ page }) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/auth/v1/signup", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/sign-in");

  await start(page).click();

  await expect(page.getByRole("status")).toHaveText("Starting your guest session");
  await expect(start(page)).toHaveAttribute("aria-disabled", "true");
  release();
  await expect(boardHeading(page)).toBeVisible();
});

test("Sign in says when guest sign-in is turned off, and Retry recovers", async ({
  page,
  auth,
}) => {
  auth.reply = "disabled";
  await page.goto("/sign-in");

  await start(page).click();

  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Guest sign-in is turned off");
  await expect(page.locator("body")).not.toContainText("raw server message");
  auth.reply = "session";
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(boardHeading(page)).toBeVisible();
});

test("Sign in says when the browser is offline, and Retry recovers", async ({ page, context }) => {
  await page.goto("/sign-in");
  await expect(signInHeading(page)).toBeVisible();
  // Offline emulation does not stop requests the fixtures answer, so the sign-up is cut too.
  const disconnected = "**/auth/v1/signup";
  await page.route(disconnected, (route) => route.abort("internetdisconnected"));
  await context.setOffline(true);

  await start(page).click();

  await expect(page.getByRole("alert")).toContainText("You appear to be offline");
  await context.setOffline(false);
  await page.unroute(disconnected);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(boardHeading(page)).toBeVisible();
});

test("Sign in says when the server fails, and Retry recovers", async ({ page, auth }) => {
  auth.reply = "error";
  await page.goto("/sign-in");

  await start(page).click();

  await expect(page.getByRole("alert")).toContainText("cannot reach its server");
  await expect(page.locator("body")).not.toContainText("raw server message");
  auth.reply = "session";
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(boardHeading(page)).toBeVisible();
});

test("another tab ending the session takes this tab off the old board for good", async ({
  page,
  context,
  tasks,
}) => {
  tasks.seed(DEMO_TASKS);
  await page.goto("/");
  await expect(page.getByText(OLD_TITLE).first()).toBeVisible();
  const other = await context.newPage();
  await other.goto("/sign-in");
  await expect(boardHeading(other)).toBeVisible();

  await endedHere(other);

  const card = page.getByRole("alert");
  await expect(card).toContainText("Guest session ended");
  await expect(card).toContainText("This guest session was ended in another tab.");
  await expect(page.getByText(OLD_TITLE)).toHaveCount(0);
  const sent = restGuests(page);

  await other.goto("/");
  await expect(signInHeading(other)).toBeVisible();
  await start(other).click();
  await expect(boardHeading(other)).toBeVisible();
  await expect(card).toBeVisible();
  expect(sent).toEqual([]);

  await page.getByRole("button", { name: "Continue" }).click();
  await expect(boardHeading(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Load sample board" })).toBeVisible();
  await expect(page.getByText(OLD_TITLE)).toHaveCount(0);
});

test("a different guest appearing in another tab gets a card that names no end", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(boardHeading(page)).toBeVisible();
  const other = await context.newPage();
  await other.goto("/sign-in");
  await expect(boardHeading(other)).toBeVisible();

  await other.evaluate((key) => {
    localStorage.removeItem(key);
  }, STORAGE_KEY);
  await other.reload();
  await expect(boardHeading(other)).toBeVisible();

  const card = page.getByRole("alert");
  await expect(card).toContainText("Guest session changed");
  await expect(card).toContainText("This tab is no longer on the current guest session.");
  await expect(card).not.toContainText("another tab");
});

test.describe("the Sign in card's rim", () => {
  const card = (page: Page) => page.getByRole("region", { name: "Sign in to Playbook" });
  const rim = (page: Page, property: string) =>
    card(page).evaluate(
      (element, name) => getComputedStyle(element, "::after").getPropertyValue(name),
      property,
    );

  test("sweeps once as the page opens", async ({ page }) => {
    await page.goto("/");
    await expect(boardHeading(page)).toBeVisible();
    await endedHere(page);
    await page.goto("/");
    await expect(signInHeading(page)).toBeVisible();
    expect(await rim(page, "animation-name")).toBe("rim-sweep");
    expect(await rim(page, "animation-iteration-count")).toBe("1");
  });

  test.describe("with reduced motion", () => {
    test.use({ reducedMotion: "reduce" });

    test("does not sweep", async ({ page }) => {
      await page.goto("/");
      await expect(boardHeading(page)).toBeVisible();
      await endedHere(page);
      await page.goto("/");
      await expect(signInHeading(page)).toBeVisible();
      expect(await rim(page, "display")).toBe("none");
    });
  });
});
