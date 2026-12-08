import type { CDPSession, Locator, Page } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { expect, test } from "./fixtures.ts";
import type { TasksBackend } from "./tasksBackend.ts";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
/** Phone and tablet: the board is narrower than its columns and scrolls sideways. */
const scrollsSideways = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;
const COLUMNS = ["To Do", "In Progress", "In Review", "Done"];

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
    // The next column is off to the right. Like a person, touch the edge with the card so the
    // board brings that column in, and come back over it as it arrives.
    const scroller = board(page).locator(".overflow-x-auto");
    const edge = await scroller.boundingBox();
    if (!edge) throw new Error("board has no box");
    await page.mouse.move(edge.x + edge.width - 40, start.y, { steps: 10 });
    await page.mouse.move(edge.x + edge.width / 2, start.y);
    await expect
      .poll(async () => (await column(page, "In Progress").boundingBox())?.x ?? Infinity)
      .toBeLessThan(edge.x + edge.width / 2);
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
  /** Moves in small steps, as a hand would; one step is a flick. */
  move: (point: { x: number; y: number }, steps?: number) => Promise<void>;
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
      move: async (point, steps = 6) => {
        await page.mouse.move(point.x, point.y, { steps });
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
    move: async (point, steps = 6) => {
      for (let step = 1; step <= steps; step += 1) {
        await touch(cdp, "touchMove", {
          x: at.x + ((point.x - at.x) * step) / steps,
          y: at.y + ((point.y - at.y) * step) / steps,
        });
      }
      at = point;
    },
    up: async () => {
      await touch(cdp, "touchEnd");
    },
  };
}

/** Whether `target`'s column covers the middle of the board. */
async function centered(page: Page, target: string, middle: number) {
  const box = await column(page, target).boundingBox();
  return box ? box.x < middle && box.x + box.width > middle : false;
}

/** The column that covers the middle of the board, if one does. */
async function centeredColumn(page: Page, middle: number) {
  for (const name of COLUMNS) if (await centered(page, name, middle)) return name;
  return null;
}

/** The side scroll's dwell, from the tokens. */
const dwellOf = (page: Page) =>
  page.evaluate(() =>
    Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--drag-edge-dwell"),
    ),
  );

/**
 * Carries a card to one edge of the board, then over `target`'s lower half once that column is
 * in view, and drops, as a person would on a phone. With `hold` the card stays at the edge until
 * `target` scrolls in, a column per dwell, and the columns that passed the middle and the time
 * held are returned. Without it the card touches the edge and comes straight back, which brings
 * in exactly one column however long each step takes; holding for the next column would race the
 * dwell, and a slow machine would scroll one column too far.
 */
async function dragAcrossEdge(
  page: Page,
  input: "mouse" | "touch",
  title: string,
  edge: "left" | "right",
  target: string,
  { hold = false }: { hold?: boolean } = {},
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
  const passed: string[] = [];
  let held = 0;
  if (hold) {
    // Wait until the target column covers the middle of the board, then leave the edge.
    const from = Date.now();
    await expect
      .poll(
        async () => {
          const now = await centeredColumn(page, middle);
          if (now && passed.at(-1) !== now) passed.push(now);
          return now === target;
        },
        { intervals: [16], timeout: 5000 },
      )
      .toBe(true);
    held = Date.now() - from;
    await hand.move({ x: middle, y: start.y });
  } else {
    await hand.move({ x: middle, y: start.y }, 1);
    await expect.poll(() => centered(page, target, middle), { timeout: 5000 }).toBe(true);
    // Stops there: past one more dwell, the board has not moved on.
    await page.waitForTimeout((await dwellOf(page)) + 200);
    expect(await centered(page, target, middle)).toBe(true);
  }

  const box = await column(page, target).boundingBox();
  if (!box) throw new Error("column has no box");
  await hand.move({ x: middle, y: box.y + box.height - 30 });
  await hand.up();
  return { passed, held };
}

test.describe("dragging across the sideways scroll on a phone or tablet", () => {
  test.beforeEach(({ page }) => {
    test.skip(!scrollsSideways(page), "the board scrolls sideways only on a phone or tablet");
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

    test(`${input}: holding at the edge still reaches Done, a column per dwell`, async ({
      page,
    }) => {
      const dwell = await dwellOf(page);
      const { passed, held } = await dragAcrossEdge(
        page,
        input,
        "Draft release notes",
        "right",
        "Done",
        { hold: true },
      );
      // Each column in turn, none skipped, and two more dwells after the first step.
      expect(passed.filter((name) => name !== "To Do")).toEqual([
        "In Progress",
        "In Review",
        "Done",
      ]);
      expect(held).toBeGreaterThanOrEqual(dwell * 2);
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
