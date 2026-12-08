import type { Locator, Page } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { expect, test } from "./fixtures.ts";

/*
 * What a screen reader needs from the create, move and comment flows, read from the accessibility
 * tree and the live regions: every control has a role and a name, dialogs are named, nothing
 * focusable hides inside aria-hidden or inert, and each result is announced once. A real
 * VoiceOver pass is still a person's job; this is the part a test can hold.
 */

declare global {
  interface Window {
    announced: string[];
  }
}

/** Records each new text a live region speaks, in order, from the first paint. */
async function recordAnnouncements(page: Page) {
  await page.addInitScript(() => {
    window.announced = [];
    const live = '[role="status"], [role="alert"], [aria-live]:not([aria-live="off"])';
    const last = new WeakMap<Element, string>();
    const read = () => {
      for (const region of document.querySelectorAll(live)) {
        const text = region.textContent.trim();
        if (text && text !== last.get(region)) window.announced.push(text);
        last.set(region, text);
      }
    };
    new MutationObserver(read).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
}

const announced = (page: Page) => page.evaluate(() => window.announced);

/** Times an announcement matching `pattern` was made. */
const timesSaid = async (page: Page, pattern: RegExp) =>
  (await announced(page)).filter((text) => pattern.test(text)).length;

/** Interactive roles in an accessibility snapshot that have no name. */
async function unnamedControls(scope: Locator) {
  const roles =
    "button|link|textbox|searchbox|combobox|checkbox|radio|switch|slider|spinbutton|tab|menuitem|menuitemradio|menuitemcheckbox|option";
  const unnamed = new RegExp(`^\\s*- '?(${roles})(?: \\[[^\\]]*\\])*'?(?::.*)?$`);
  return (await scope.ariaSnapshot()).split("\n").filter((line) => unnamed.test(line));
}

/** Focusable elements hidden from assistive technology, which a keyboard could land on unseen. */
const focusableInHidden = (page: Page) =>
  page.evaluate(() => {
    const focusable =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
    return [...document.querySelectorAll<HTMLElement>(focusable)]
      .filter((element) => element.closest('[aria-hidden="true"]') && !element.closest("[inert]"))
      .filter(
        (element) => element.tabIndex >= 0 && getComputedStyle(element).visibility !== "hidden",
      )
      .map((element) => element.outerHTML.slice(0, 120));
  });

/** Every open dialog has a name. */
async function unnamedDialogs(page: Page) {
  const snapshot = await page.locator("body").ariaSnapshot();
  return snapshot.split("\n").filter((line) => /^\s*- '?(dialog|alertdialog)'?(:|$)/.test(line));
}

/**
 * Readable controls and dialogs. With no dialog open nothing hidden may be focusable. An open
 * drawer hides the page behind it with aria-hidden but keeps it clickable, so the hidden page stays
 * focusable by design: there the check is that the keyboard can never leave the drawer for it.
 */
async function expectReadable(page: Page, scope: Locator, where: string, trap?: Locator) {
  expect(await unnamedControls(scope), `unnamed controls in ${where}`).toEqual([]);
  expect(await unnamedDialogs(page), `unnamed dialogs in ${where}`).toEqual([]);
  if (!trap) {
    expect(await focusableInHidden(page), `focusable but hidden in ${where}`).toEqual([]);
    return;
  }
  // The drawer's focus guards pass focus straight back in, so each press is read once it settles.
  for (let presses = 0; presses < 40; presses += 1) {
    await page.keyboard.press("Tab");
    await expect
      .poll(() => trap.evaluate((dialog) => dialog.contains(document.activeElement)), {
        message: `focus stays in ${where}`,
      })
      .toBe(true);
  }
}

const board = (page: Page) => page.getByRole("region", { name: "Board", exact: true });
const cardTitle = (page: Page, title: string) =>
  board(page)
    .getByRole("article", { name: title })
    .getByRole("button", { name: title, exact: true });

test.beforeEach(async ({ page, tasks }) => {
  test.skip(test.info().project.name !== "desktop", "the tree is the same on every screen");
  tasks.seed(DEMO_TASKS);
  await recordAnnouncements(page);
  await page.goto("/");
  await expect(board(page).getByRole("article").first()).toBeVisible();
});

test("creating a task: named controls, a named drawer, and the save said once", async ({
  page,
}) => {
  await expectReadable(page, page.locator("body"), "the board");
  await page.getByRole("banner").getByRole("button", { name: "New task" }).click();
  const drawer = page.getByRole("dialog", { name: "Untitled task" });
  await expect(drawer.getByRole("textbox", { name: "Title" })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Plan the screen reader pass");
  await page.keyboard.press("Enter");
  const named = page.getByRole("dialog", { name: "Plan the screen reader pass" });
  await expect(named.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await expectReadable(page, named, "the new task's drawer", named);
  expect(await timesSaid(page, /^Saved$/)).toBe(await timesSaid(page, /^Saving…$/));
});

test("moving a card: the lift, each step and the drop are said once each", async ({ page }) => {
  const title = "Draft release notes";
  await cardTitle(page, title).focus();
  await page.keyboard.press("Space");
  await expect.poll(() => timesSaid(page, /^Picked up Draft release notes\./)).toBe(1);
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => timesSaid(page, /Draft release notes.*In Progress/)).toBeGreaterThan(0);
  await page.keyboard.press("Space");
  await expect
    .poll(() => timesSaid(page, /^Moved Draft release notes to In Progress, position \d+ of \d+$/))
    .toBe(1);
  await expectReadable(page, page.locator("body"), "the board after a move");
  // The card keeps focus and its name, so the next key acts on it.
  await expect(cardTitle(page, title)).toBeFocused();
});

test("commenting: named controls, focus kept in the drawer, and the comment said as saved once", async ({
  page,
}) => {
  await cardTitle(page, "Draft release notes").click();
  const drawer = page.getByRole("dialog", { name: "Draft release notes" });
  await expectReadable(page, drawer, "the drawer", drawer);
  const before = await timesSaid(page, /^Saved$/);
  await drawer.getByRole("textbox", { name: "Comment" }).fill("Ready for review");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(drawer.getByRole("list", { name: "Comments" })).toContainText("Ready for review");
  await expect.poll(() => timesSaid(page, /^Saved$/)).toBe(before + 1);
});

test("a failed save in the drawer is alerted once", async ({ page, tasks }) => {
  await cardTitle(page, "Draft release notes").click();
  const drawer = page.getByRole("dialog", { name: "Draft release notes" });
  tasks.failNextWrite();
  await drawer
    .getByRole("radiogroup", { name: "Priority" })
    .getByRole("radio", { name: "High" })
    .click();
  await expect(drawer.getByRole("alert")).toContainText("Could not save the change");
  await expectReadable(page, drawer, "the drawer with a failed save", drawer);
  expect(await timesSaid(page, /Could not save the change/)).toBe(1);
});

test("a comment that fails to send is said once, by the composer", async ({ page, tasks }) => {
  await cardTitle(page, "Draft release notes").click();
  const drawer = page.getByRole("dialog", { name: "Draft release notes" });
  tasks.failNextWrite();
  await drawer.getByRole("textbox", { name: "Comment" }).fill("Ready for review");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(drawer.getByRole("alert")).toContainText("This comment was not sent.");
  // The toast still shows the failure, with its Retry, but does not say it a second time.
  await expect(page.getByText("Could not send the comment.")).toBeVisible();
  await expectReadable(page, drawer, "the drawer with a failed comment", drawer);
  expect(await timesSaid(page, /not sent|Could not send the comment/)).toBe(1);
});

test("a refused field says why once", async ({ page }) => {
  await cardTitle(page, "Draft release notes").click();
  const drawer = page.getByRole("dialog", { name: "Draft release notes" });
  const subtask = drawer.getByRole("textbox", { name: "New subtask" });
  await subtask.fill("x".repeat(201));
  await page.keyboard.press("Enter");
  await expect(subtask).toHaveAccessibleDescription("Use 200 characters or fewer.");
  await page.keyboard.press("Enter");
  await expect.poll(() => timesSaid(page, /^Use 200 characters or fewer\.$/)).toBe(1);
  await page.keyboard.press("Enter");
  expect(await timesSaid(page, /^Use 200 characters or fewer\.$/)).toBe(1);
});
