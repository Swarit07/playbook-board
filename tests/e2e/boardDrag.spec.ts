import type { CDPSession, Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const column = (page: Page, name: string) =>
  board(page).getByRole("region", { name: new RegExp(`^${name}, \\d+ tasks?$`) });
const card = (page: Page, title: string) => board(page).getByRole("article", { name: title });
const titles = (page: Page, name: string) => column(page, name).getByRole("heading", { level: 3 });

async function center(locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("element has no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

/** A pointer drag in small steps, as a hand would make it. */
async function mouseDrag(page: Page, from: Locator, to: { x: number; y: number }) {
  const start = await center(from);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 10, start.y + 10, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 20 });
  await page.mouse.move(to.x, to.y + 1, { steps: 2 });
  await page.mouse.up();
}

/**
 * dnd kit starts listening for arrow keys one timer tick after a lift. A person can't type
 * inside that tick; a test can, so it lets the tick pass.
 */
async function afterLift(page: Page) {
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function touch(
  cdp: CDPSession,
  type: "touchStart" | "touchMove" | "touchEnd",
  point?: { x: number; y: number },
) {
  await cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: point ? [{ x: point.x, y: point.y }] : [],
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(column(page, "To Do")).toBeVisible();
});

test("a pointer drag moves a card to the bottom of another column", async ({ page }) => {
  const dragged = card(page, "Draft release notes");
  const start = await center(dragged);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 10, start.y + 10, { steps: 4 });

  if (isPhone(page)) {
    // The next column is off to the right. Like a person, hold the card near the edge until
    // the board has scrolled it into view, then move back over it.
    const scroller = board(page).locator(".overflow-x-auto");
    const edge = await scroller.boundingBox();
    if (!edge) throw new Error("board has no box");
    await page.mouse.move(edge.x + edge.width - 40, start.y, { steps: 10 });
    await expect
      .poll(async () => (await column(page, "In Progress").boundingBox())?.x ?? Infinity, {
        intervals: [16],
      })
      .toBeLessThan(edge.x + edge.width / 2);
    await page.mouse.move(edge.x + edge.width / 2, start.y, { steps: 4 });
  }

  const target = await column(page, "In Progress").boundingBox();
  if (!target) throw new Error("column has no box");
  const to = { x: target.x + target.width / 2, y: target.y + target.height - 30 };
  await page.mouse.move(to.x, to.y, { steps: 20 });
  await page.mouse.move(to.x, to.y + 1, { steps: 2 });
  await page.mouse.up();

  await expect(titles(page, "In Progress")).toHaveText([
    "Redesign the settings page",
    "Add CSV export to reports",
    "Draft release notes",
  ]);
  await expect(titles(page, "To Do")).toHaveText([
    "Write onboarding checklist",
    "Plan customer interviews",
  ]);
  await expect(
    card(page, "Draft release notes").getByRole("button", {
      name: "Draft release notes",
      exact: true,
    }),
  ).toBeFocused();
});

test("a pointer drag reorders a card within its column", async ({ page }) => {
  const first = await center(card(page, "Write onboarding checklist"));
  await mouseDrag(page, card(page, "Plan customer interviews"), {
    x: first.x,
    y: first.box.y + 4,
  });

  await expect(titles(page, "To Do")).toHaveText([
    "Plan customer interviews",
    "Write onboarding checklist",
    "Draft release notes",
  ]);
});

test("a card moves by keyboard alone, and focus stays on it", async ({ page }) => {
  const title = "Write onboarding checklist";
  const handle = card(page, title).getByRole("button", { name: title, exact: true });

  // From the main landmark: the column's "+", the card's right arrow, then the card itself.
  await page.locator("main").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(handle).toBeFocused();

  await page.keyboard.press("Space");
  await expect(board(page).getByRole("status").filter({ hasText: "Picked up" })).toHaveText(
    `Picked up ${title}. To Do, position 1 of 3.`,
  );
  await afterLift(page);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");

  await expect(titles(page, "In Review")).toHaveText(["Update pricing page copy", title]);
  await expect(board(page).getByRole("status").filter({ hasText: "Moved" })).toHaveText(
    `Moved ${title} to In Review, position 2 of 2`,
  );
  await expect(card(page, title).getByRole("button", { name: title, exact: true })).toBeFocused();
});

test("Escape cancels a keyboard drag", async ({ page }) => {
  const title = "Write onboarding checklist";
  await card(page, title).getByRole("button", { name: title, exact: true }).focus();
  await page.keyboard.press("Space");
  await afterLift(page);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");

  await expect(titles(page, "To Do").first()).toHaveText(title);
  await expect(titles(page, "In Progress")).toHaveCount(2);
});

test.describe("touch", () => {
  test.beforeEach(({ page }) => {
    test.skip(!isPhone(page), "touch runs on the phone project");
  });

  test("holding a card lifts it, and it can be dropped in another column", async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const from = await center(card(page, "Write onboarding checklist"));
    const below = await center(card(page, "Plan customer interviews"));

    await touch(cdp, "touchStart", from);
    await page.waitForTimeout(400);
    for (let step = 1; step <= 10; step += 1) {
      await touch(cdp, "touchMove", {
        x: from.x,
        y: from.y + ((below.y + below.box.height / 2 - from.y) * step) / 10,
      });
    }
    await touch(cdp, "touchEnd");

    await expect(titles(page, "To Do")).toHaveText([
      "Draft release notes",
      "Plan customer interviews",
      "Write onboarding checklist",
    ]);
  });

  test("a quick swipe scrolls the columns and drags nothing", async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const scroller = board(page).locator(".overflow-x-auto");
    const before = await scroller.evaluate((el) => el.scrollLeft);
    const from = await center(card(page, "Draft release notes"));

    await touch(cdp, "touchStart", from);
    for (let step = 1; step <= 8; step += 1) {
      await touch(cdp, "touchMove", { x: from.x - step * 30, y: from.y });
    }
    await touch(cdp, "touchEnd");

    await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before);
    await expect(titles(page, "To Do")).toHaveText([
      "Write onboarding checklist",
      "Draft release notes",
      "Plan customer interviews",
    ]);
  });
});
