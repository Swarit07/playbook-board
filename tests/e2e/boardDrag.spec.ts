import type { CDPSession, Locator, Page } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { expect, test } from "./fixtures.ts";
import type { TasksBackend } from "./tasksBackend.ts";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

const board = (page: Page) => page.getByRole("region", { name: "Board" });
const column = (page: Page, name: string) =>
  board(page).getByRole("region", { name: new RegExp(`^${name}, \\d+ tasks?$`) });
const card = (page: Page, title: string) => board(page).getByRole("article", { name: title });
const titles = (page: Page, name: string) => column(page, name).getByRole("heading", { level: 3 });

/** Waits for the move to reach the server, then reloads and checks the board kept it. */
async function expectSavedAfterReload(page: Page, tasks: TasksBackend, check: () => Promise<void>) {
  await expect.poll(() => tasks.writes.length).toBeGreaterThan(0);
  await page.reload();
  await expect(column(page, "To Do")).toBeVisible();
  await check();
}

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

test.beforeEach(async ({ page, tasks }) => {
  tasks.seed(DEMO_TASKS);
  await page.goto("/");
  await expect(column(page, "To Do")).toBeVisible();
  // The panes above the board push it down; start each drag with the board at the top.
  await board(page).evaluate((element) => {
    element.scrollIntoView({ block: "start" });
  });
});

test("a pointer drag moves a card to the bottom of another column", async ({ page, tasks }) => {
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

  await expectSavedAfterReload(page, tasks, async () => {
    await expect(titles(page, "In Progress")).toHaveText([
      "Redesign the settings page",
      "Add CSV export to reports",
      "Draft release notes",
    ]);
  });
});

test("a pointer drag reorders a card within its column", async ({ page, tasks }) => {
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

  await expectSavedAfterReload(page, tasks, async () => {
    await expect(titles(page, "To Do")).toHaveText([
      "Plan customer interviews",
      "Write onboarding checklist",
      "Draft release notes",
    ]);
  });
});

test("a card moves by keyboard alone, and focus stays on it", async ({ page, tasks }) => {
  const title = "Write onboarding checklist";
  const handle = card(page, title).getByRole("button", { name: title, exact: true });

  // From the column's "+": the card's right arrow, then the card.
  await page.getByRole("button", { name: "Add task to To Do" }).focus();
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

  await expectSavedAfterReload(page, tasks, async () => {
    await expect(titles(page, "In Review")).toHaveText(["Update pricing page copy", title]);
  });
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
  test.beforeEach(() => {
    test.skip(test.info().project.use.hasTouch !== true, "touch runs on the touch projects");
  });

  test("holding a card lifts it, and it can be dropped in another column", async ({
    page,
    tasks,
  }) => {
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

    await expectSavedAfterReload(page, tasks, async () => {
      await expect(titles(page, "To Do")).toHaveText([
        "Draft release notes",
        "Plan customer interviews",
        "Write onboarding checklist",
      ]);
    });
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

/** Mouse or touch, behind one interface, so both input paths run the same drag. */
interface Hand {
  down: (point: { x: number; y: number }) => Promise<void>;
  move: (point: { x: number; y: number }) => Promise<void>;
  up: () => Promise<void>;
}

async function handFor(page: Page, input: "mouse" | "touch"): Promise<Hand> {
  if (input === "mouse") {
    let at = { x: 0, y: 0 };
    return {
      down: async (point) => {
        at = point;
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
      },
      move: async (point) => {
        // Small steps, as a hand would make them.
        await page.mouse.move(point.x, point.y, { steps: 6 });
        at = point;
      },
      up: async () => {
        await page.mouse.move(at.x, at.y + 1);
        await page.mouse.up();
      },
    };
  }
  const cdp = await page.context().newCDPSession(page);
  let at = { x: 0, y: 0 };
  return {
    down: async (point) => {
      at = point;
      await touch(cdp, "touchStart", point);
      await page.waitForTimeout(400); // past the press delay
    },
    move: async (point) => {
      for (let step = 1; step <= 6; step += 1) {
        await touch(cdp, "touchMove", {
          x: at.x + ((point.x - at.x) * step) / 6,
          y: at.y + ((point.y - at.y) * step) / 6,
        });
      }
      at = point;
    },
    up: async () => {
      await touch(cdp, "touchEnd");
    },
  };
}

/**
 * Carries a card toward one edge of the board and holds it there until `target` scrolls into
 * view, then moves over that column's lower half and drops, as a person would on a phone.
 */
async function dragAcrossEdge(
  page: Page,
  input: "mouse" | "touch",
  title: string,
  edge: "left" | "right",
  target: string,
) {
  const hand = await handFor(page, input);
  const start = await center(card(page, title));
  const scroller = await board(page).locator(".overflow-x-auto").boundingBox();
  if (!scroller) throw new Error("board has no box");
  const middle = scroller.x + scroller.width / 2;

  await hand.down(start);
  await hand.move({ x: start.x + (edge === "right" ? 10 : -10), y: start.y });
  const edgeX = edge === "right" ? scroller.x + scroller.width - 12 : scroller.x + 12;
  await hand.move({ x: edgeX, y: start.y });
  // Wait until the target column covers the middle of the board, then leave the edge.
  await expect
    .poll(
      async () => {
        const box = await column(page, target).boundingBox();
        return box ? box.x < middle && box.x + box.width > middle : false;
      },
      { intervals: [16], timeout: 5000 },
    )
    .toBe(true);
  await hand.move({ x: middle, y: start.y });

  const box = await column(page, target).boundingBox();
  if (!box) throw new Error("column has no box");
  await hand.move({ x: middle, y: box.y + box.height - 30 });
  await hand.up();
}

test.describe("dragging across the sideways scroll on a phone", () => {
  test.beforeEach(({ page }) => {
    test.skip(!isPhone(page), "the board scrolls sideways only on a phone");
  });

  for (const input of ["mouse", "touch"] as const) {
    test(`${input}: the edge brings in the next column and stops there`, async ({ page }) => {
      await dragAcrossEdge(page, input, "Draft release notes", "right", "In Progress");
      await expect(titles(page, "In Progress")).toHaveText([
        "Redesign the settings page",
        "Add CSV export to reports",
        "Draft release notes",
      ]);
    });

    test(`${input}: holding at the edge still reaches Done`, async ({ page }) => {
      await dragAcrossEdge(page, input, "Draft release notes", "right", "Done");
      await expect(titles(page, "Done").last()).toHaveText("Draft release notes");
      await expect(titles(page, "In Progress")).toHaveCount(2);
    });

    test(`${input}: the left edge brings back the previous column`, async ({ page }) => {
      await column(page, "Done").scrollIntoViewIfNeeded();
      await dragAcrossEdge(page, input, "Set up the team calendar", "left", "In Review");
      await expect(titles(page, "In Review")).toHaveText([
        "Update pricing page copy",
        "Set up the team calendar",
      ]);
      await expect(titles(page, "Done")).toHaveText(["Fix the broken sign-up email link"]);
    });
  }
});

test("holding a card at the bottom of a short window still scrolls the page", async ({ page }) => {
  const size = page.viewportSize();
  if (!size) throw new Error("no viewport");
  await page.setViewportSize({ width: size.width, height: 420 });
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });

  const start = await center(card(page, "Write onboarding checklist"));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, start.y + 10, { steps: 4 });
  await page.mouse.move(start.x, 410, { steps: 10 });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});
