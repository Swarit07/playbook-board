import type { Page } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { expect, test } from "./fixtures.ts";

/*
 * Rough use: what a hurried or careless person does. Double clicks, opening and closing in a
 * burst, letting go of a drag with Escape, very long titles, a board of 200 cards, a resize in the
 * middle of a drag. Each ends in the state of the last action, with nothing duplicated or stuck.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const board = (page: Page) => page.getByRole("region", { name: "Board", exact: true });
const card = (page: Page, title: string) => board(page).getByRole("article", { name: title });
const cardTitle = (page: Page, title: string) =>
  card(page, title).getByRole("button", { name: title, exact: true });
const column = (page: Page, name: string) =>
  board(page).getByRole("list", { name: new RegExp(`^${name}`) });

/** dnd kit starts listening for arrow keys one timer tick after a lift. */
const afterLift = (page: Page) =>
  page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));

test.describe("double clicks", () => {
  test("New task opens one drawer and makes one task", async ({ page, tasks }) => {
    tasks.seed(DEMO_TASKS);
    await page.goto("/");
    await expect(cardTitle(page, DEMO_TASKS[0]?.title ?? "")).toBeVisible();
    await page.getByRole("banner").getByRole("button", { name: "New task" }).dblclick();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await page.keyboard.type("Once only");
    await page.keyboard.press("Enter");
    await expect.poll(() => tasks.rows.filter((row) => row.title === "Once only").length).toBe(1);
    expect(tasks.rows).toHaveLength(DEMO_TASKS.length + 1);
  });

  test("Load sample board loads it once", async ({ page, tasks }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Load sample board" }).dblclick();
    await expect(board(page).getByRole("article").first()).toBeVisible();
    await page.waitForTimeout(300);
    const titles = tasks.rows.map((row) => row.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  test("Add member adds one member", async ({ page, tasks }) => {
    tasks.seed(DEMO_TASKS);
    await page.goto("/");
    if (isPhone(page)) await page.getByRole("button", { name: "Open navigation" }).click();
    const sidebar = page.getByRole("complementary", { name: "Sidebar" });
    await sidebar.getByRole("textbox", { name: "Name" }).fill("Ada Lee");
    await sidebar.getByRole("button", { name: "Add member" }).dblclick();
    await expect(sidebar.getByRole("list", { name: "Team members" })).toContainText("Ada Lee");
    await page.waitForTimeout(300);
    expect(tasks.members.map((member) => member.name)).toEqual(["Ada Lee"]);
  });

  test("Delete deletes one task and shows one Undo", async ({ page, tasks }) => {
    tasks.seed(DEMO_TASKS);
    await page.goto("/");
    await cardTitle(page, "Draft release notes").click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete task" }).dblclick();
    await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(1);
    await expect(board(page).getByRole("article")).toHaveCount(DEMO_TASKS.length - 1);
  });
});

test.describe("open and close in a burst", () => {
  test.beforeEach(async ({ page, tasks }) => {
    tasks.seed(DEMO_TASKS);
    await page.goto("/");
    await expect(cardTitle(page, "Draft release notes")).toBeVisible();
  });

  test("a card clicked while its drawer closes opens it again, focus inside", async ({ page }) => {
    test.skip(isPhone(page), "on a phone the drawer covers the card until it has closed");
    // While a drawer closes, the board behind is still hidden from the tree, so the card is
    // reached by its markup, as a hurried pointer reaches it.
    const title = board(page).locator("article h3 button", { hasText: "Draft release notes" });
    const drawer = page.getByRole("dialog", { name: "Draft release notes" });
    await title.click();
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await title.click();
    await expect(drawer).toBeVisible();
    await expect.poll(() => drawer.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.waitForTimeout(500);
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    await expect(cardTitle(page, "Draft release notes")).toBeFocused();
  });

  test("opening and closing the drawer over and over leaves it closed, focus on the card", async ({
    page,
  }) => {
    const drawer = page.getByRole("dialog", { name: "Draft release notes" });
    for (let i = 0; i < 5; i += 1) {
      await cardTitle(page, "Draft release notes").click();
      await expect(drawer).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(drawer).toHaveCount(0);
    }
    await expect(cardTitle(page, "Draft release notes")).toBeFocused();
  });

  test("every press on the status trigger counts, even inside the menu's transition", async ({
    page,
  }) => {
    await cardTitle(page, "Draft release notes").click();
    const drawer = page.getByRole("dialog", { name: "Draft release notes" });
    const status = drawer.getByRole("button", { name: /^Status:/ });
    await expect(status).toBeVisible();
    // The drawer slides in; the presses go where the trigger rests.
    await expect
      .poll(() => drawer.evaluate((element) => element.getAnimations({ subtree: true }).length))
      .toBe(0);
    const box = await status.boundingBox();
    if (!box) throw new Error("The status trigger has no box");
    const tap = isPhone(page);
    const press = async () => {
      if (tap) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };
    let step = "";
    const settleOn = (open: boolean) =>
      expect(status, step).toHaveAttribute("aria-expanded", open ? "true" : "false");
    const popup = page.getByRole("menu", { name: "Status", includeHidden: true });
    const midTransition = async () =>
      (await popup.count()) > 0 &&
      (await popup.evaluate((element) => element.getAnimations().length > 0));
    // Each press goes in as soon as the last one has shown, or 60 or 120 ms later: all inside the
    // menu's 180 ms transition, however fast the machine renders. Two presses closer together
    // than one render read the same state and act as one; no person presses that fast.
    let pressedMidTransition = 0;
    for (const gap of [0, 60, 120]) {
      for (const presses of [2, 3]) {
        step = `gap ${String(gap)}, ${String(presses)} presses`;
        for (let i = 0; i < presses; i += 1) {
          if (i > 0 && (await midTransition())) pressedMidTransition += 1;
          await press();
          await settleOn(i % 2 === 0);
          await page.waitForTimeout(gap);
        }
        // Nothing undoes the last press once its transition has run out.
        await page.waitForTimeout(250);
        await settleOn(presses % 2 === 1);
        if (presses % 2 === 1) {
          await page.keyboard.press("Escape");
          await settleOn(false);
          await page.waitForTimeout(250);
        }
      }
    }
    expect(pressedMidTransition, "presses that landed while the menu was moving").toBeGreaterThan(
      0,
    );
    // The keyboard: Enter opens it, Escape closes it, each as soon as the last has shown.
    for (const gap of [0, 60, 120]) {
      step = `keyboard, gap ${String(gap)}`;
      for (let i = 0; i < 4; i += 1) {
        if (i % 2 === 0) {
          await status.focus();
          await page.keyboard.press("Enter");
        } else await page.keyboard.press("Escape");
        await settleOn(i % 2 === 0);
        await page.waitForTimeout(gap);
      }
      await page.waitForTimeout(250);
      await settleOn(false);
      await expect(drawer).toBeVisible();
    }
  });

  test("the status menu and a picker end in the last state", async ({ page }) => {
    await cardTitle(page, "Draft release notes").click();
    const drawer = page.getByRole("dialog", { name: "Draft release notes" });
    const status = drawer.getByRole("button", { name: /^Status:/ });
    const menu = page.getByRole("menu", { name: "Status" });
    // Each press toggles it; the next test presses inside the menu's transition too.
    for (let i = 0; i < 5; i += 1) {
      await status.click();
      await expect(menu).toHaveCount(i % 2 === 0 ? 1 : 0);
    }
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu", { name: "Status" })).toHaveCount(0);
    await expect(status).toBeFocused();
    const picker = drawer.getByRole("combobox", { name: /^Assignees:/ });
    for (let i = 0; i < 4; i += 1) await picker.click();
    await expect(page.getByRole("combobox", { name: "Search assignees" })).toBeHidden();
    await expect(drawer).toBeVisible();
  });

  test("the command menu ends closed after an even number of shortcuts", async ({ page }) => {
    await board(page).focus();
    for (let i = 0; i < 6; i += 1) await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog", { name: "Command menu" })).toHaveCount(0);
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog", { name: "Command menu" })).toBeVisible();
  });

  test("the sidebar ends in the last state", async ({ page }) => {
    if (isPhone(page)) {
      const open = page.getByRole("button", { name: "Open navigation" });
      for (let i = 0; i < 3; i += 1) {
        await open.click();
        await page.keyboard.press("Escape");
      }
      await expect(open).toBeFocused();
      return;
    }
    test.skip(test.info().project.name !== "desktop", "the sidebar collapses on desktop");
    for (let i = 0; i < 5; i += 1) {
      await page.getByRole("button", { name: /^(Collapse|Expand) sidebar$/ }).click();
    }
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  });
});

test.describe("letting go of a drag with Escape", () => {
  test.beforeEach(async ({ page, tasks }) => {
    tasks.seed(DEMO_TASKS);
    await page.goto("/");
    await expect(cardTitle(page, "Draft release notes")).toBeVisible();
  });

  test("by pointer: the card stays where it was and no copy is left", async ({ page }) => {
    test.skip(isPhone(page), "a mouse drag; touch drags are in boardDrag.spec");
    const box = await cardTitle(page, "Draft release notes").boundingBox();
    const target = await column(page, "Done").boundingBox();
    if (!box || !target) throw new Error("no layout");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 20, box.y + 20, { steps: 4 });
    await page.mouse.move(target.x + target.width / 2, target.y + 20, { steps: 10 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(
      column(page, "To Do").getByRole("article", { name: "Draft release notes" }),
    ).toHaveCount(1);
    await expect(page.locator("[inert] article, article[inert]")).toHaveCount(0);
  });

  test("by keyboard: the card returns and keeps focus", async ({ page }) => {
    await cardTitle(page, "Draft release notes").focus();
    await page.keyboard.press("Space");
    await afterLift(page);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await expect(
      column(page, "To Do").getByRole("article", { name: "Draft release notes" }),
    ).toHaveCount(1);
    await expect(cardTitle(page, "Draft release notes")).toBeFocused();
  });

  test("a keyboard move lands each step at once", async ({ page }) => {
    await cardTitle(page, "Draft release notes").focus();
    await page.keyboard.press("Space");
    await afterLift(page);
    await page.keyboard.press("ArrowDown");
    // Every card on the board settles with no transition running.
    const moving = await board(page)
      .locator("li")
      .evaluateAll(
        (items) =>
          items.filter((item) => {
            const { transitionDuration } = getComputedStyle(item);
            return transitionDuration.split(",").some((part) => parseFloat(part) > 0);
          }).length,
      );
    expect(moving).toBe(0);
    await page.keyboard.press("Space");
    await expect(cardTitle(page, "Draft release notes")).toBeFocused();
  });
});

test("very long titles stay inside their card, the drawer and the command menu", async ({
  page,
  tasks,
}) => {
  const long = "Averyveryverylongtitlewithnospaces".repeat(6).slice(0, 200);
  tasks.seed([{ title: long, status: "todo", position: 1000 }]);
  await page.goto("/");
  const article = card(page, long);
  await expect(article).toBeVisible();
  const overflow = (locator: ReturnType<Page["locator"]>) =>
    locator.evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(await overflow(article)).toBeLessThanOrEqual(0);
  await cardTitle(page, long).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();
  expect(await overflow(drawer)).toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape");
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Search tasks or run a command" })
    .click();
  const menu = page.getByRole("dialog", { name: "Command menu" });
  await menu.getByRole("combobox").fill("Averyvery");
  await expect(menu.getByRole("option").first()).toBeVisible();
  expect(await overflow(menu)).toBeLessThanOrEqual(0);
});

test("a board of 200 cards loads and a keyboard move stays quick", async ({ page, tasks }) => {
  test.skip(test.info().project.name !== "desktop", "one size is enough for the timing");
  const statuses = ["todo", "in_progress", "in_review", "done"];
  tasks.seed(
    Array.from({ length: 200 }, (_, index) => ({
      title: `Card ${String(index + 1)}`,
      status: statuses[index % 4] ?? "todo",
      position: (Math.floor(index / 4) + 1) * 1000,
    })),
  );
  await page.goto("/");
  await expect(board(page).getByRole("article")).toHaveCount(200);
  await cardTitle(page, "Card 1").focus();
  await page.keyboard.press("Space");
  await afterLift(page);
  const started = Date.now();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.textContent ?? ""))
    .toBe("Card 1");
  expect(Date.now() - started).toBeLessThan(1500);
});

test("a resize in the middle of a drag ends it cleanly", async ({ page, tasks }) => {
  test.skip(test.info().project.name !== "desktop", "starts from the desktop layout");
  tasks.seed(DEMO_TASKS);
  await page.goto("/");
  const box = await cardTitle(page, "Draft release notes").boundingBox();
  if (!box) throw new Error("no layout");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, box.y + 30, { steps: 5 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.mouse.move(100, 400, { steps: 5 });
  await page.mouse.up();
  await expect(board(page).getByRole("article")).toHaveCount(DEMO_TASKS.length);
  await expect(card(page, "Draft release notes")).toHaveCount(1);
});
