import type { Locator, Page } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { expect, test } from "./fixtures.ts";
import type { SeedTask } from "./tasksBackend.ts";

/** The browser's date, as the app reads it. */
const today = () => new Date().toLocaleDateString("en-CA");

/** Tasks due today, each in its own lane of the Due ahead timeline. */
const dueToday = (count: number): SeedTask[] =>
  Array.from({ length: count }, (_, index) => ({
    status: "todo",
    title: `Due today ${String(index + 1)}`,
    priority: "normal",
    position: (index + 1) * 1000,
    due_date: today(),
  }));

const duePane = (page: Page) => page.getByRole("region", { name: "Due ahead" });
const lanes = (page: Page) => duePane(page).locator("[data-timeline-lanes]");
const marks = (page: Page) =>
  duePane(page).getByRole("list", { name: "Due in the next two weeks" }).getByRole("button");

/** Fails unless every mark's box lies wholly inside the lanes' box and the well's. */
async function expectMarksInside(page: Page, where: string) {
  const outers = await Promise.all([
    lanes(page).boundingBox(),
    duePane(page).locator("[data-kpi-well]").boundingBox(),
  ]);
  const boxes = await Promise.all(
    (await marks(page).all()).map((mark: Locator) => mark.boundingBox()),
  );
  expect(boxes.length, where).toBeGreaterThan(0);
  for (const outer of outers) {
    if (!outer) throw new Error("the lanes or the well have no box");
    for (const box of boxes) {
      if (!box) throw new Error("a mark has no box");
      expect(box.y, `${where}: top`).toBeGreaterThanOrEqual(outer.y);
      expect(box.y + box.height, `${where}: bottom`).toBeLessThanOrEqual(outer.y + outer.height);
      expect(box.x, `${where}: left`).toBeGreaterThanOrEqual(outer.x);
      expect(box.x + box.width, `${where}: right`).toBeLessThanOrEqual(outer.x + outer.width);
    }
  }
}

test.describe("the Due ahead lanes", () => {
  test("never cut a mark with the sample board", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Load sample board" }).click();
    await expect(marks(page).first()).toBeVisible();
    await expectMarksInside(page, "the sample board");
  });

  test("draw only the lanes that fit, and count the rest", async ({ page, tasks }) => {
    tasks.seed(dueToday(7));
    await page.goto("/");
    await expect(duePane(page).getByText(/^and \d+ more/)).toBeVisible();
    await expectMarksInside(page, "seven tasks due today");
    const shown = await marks(page).count();
    expect(shown).toBeLessThan(7);
    await expect(duePane(page).getByText(/^and \d+ more/)).toHaveText(
      new RegExp(`^and ${String(7 - shown)} more`),
    );
  });

  test("draw every mark, and say nothing more, when every lane fits", async ({ page, tasks }) => {
    tasks.seed(dueToday(1));
    await page.goto("/");
    await expect(marks(page)).toHaveCount(1);
    await expect(duePane(page).getByText(/^and \d+ more/)).toHaveCount(0);
    await expectMarksInside(page, "one task due today");
  });

  test("sit below the legend however it wraps", async ({ page, tasks }) => {
    test.skip(test.info().project.name === "phone", "sets its own widths, from the tablet's up");
    tasks.seed([...DEMO_TASKS, ...dueToday(3)]);
    for (const width of [768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const well = duePane(page).locator("[data-kpi-well]");
      await well.scrollIntoViewIfNeeded();
      const legend = well.getByText("Urgent", { exact: true }).locator("..");
      const [legendBox, lanesBox] = await Promise.all([
        legend.boundingBox(),
        lanes(page).boundingBox(),
      ]);
      if (!legendBox || !lanesBox) throw new Error("the legend or the lanes have no box");
      expect(lanesBox.y, `at ${String(width)} px`).toBeGreaterThanOrEqual(
        legendBox.y + legendBox.height,
      );
    }
  });
});

test.describe("the command menu with the on-screen keyboard up", () => {
  test("the page asks to be resized, not overlaid, by the keyboard", async ({ page }) => {
    await page.goto("/");
    const content = await page.locator('meta[name="viewport"]').getAttribute("content");
    expect(content?.split(",").map((part) => part.trim())).toContain(
      "interactive-widget=resizes-content",
    );
  });

  test("fits a short phone screen, its results scrolling inside it", async ({ page, tasks }) => {
    test.skip(test.info().project.name !== "phone", "the phone layout");
    tasks.seed(DEMO_TASKS);
    // A phone with the keyboard up: the layout viewport the page is resized to.
    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto("/");
    await page.getByRole("button", { name: /Search tasks or run a command/ }).click();
    const menu = page.getByRole("dialog", { name: "Command menu" });
    await expect(menu).toBeVisible();
    await menu.evaluate((element) =>
      Promise.all(element.getAnimations().map((animation) => animation.finished)),
    );

    const box = await menu.boundingBox();
    if (!box) throw new Error("the menu has no box");
    expect(box.y + box.height).toBeLessThanOrEqual(500);
    await expect(menu.getByText("esc to close")).toBeInViewport();
    const list = menu.getByRole("listbox", { name: "Results" });
    const fit = await list.evaluate((element) => ({
      scrolls: element.scrollHeight > element.clientHeight,
      maxHeight: parseFloat(getComputedStyle(element).maxHeight),
      height: element.getBoundingClientRect().height,
    }));
    expect(fit.scrolls).toBe(true);
    expect(fit.height).toBeLessThan(fit.maxHeight);
  });
});

test("Insights widget subtitles wrap under their titles rather than being cut", async ({
  page,
  tasks,
}) => {
  test.skip(test.info().project.name === "phone", "sets its own widths");
  tasks.seed(DEMO_TASKS);
  for (const width of [360, 390, 768, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/insights");
    const titles = page.getByRole("main").getByRole("heading", { level: 2 });
    await expect(titles.first()).toBeVisible();
    const cut = await titles.evaluateAll((headings) =>
      headings
        .map((heading) => heading.nextElementSibling)
        .filter((sub): sub is HTMLElement => sub instanceof HTMLElement)
        .filter((sub) => sub.scrollWidth > sub.clientWidth)
        .map((sub) => sub.textContent),
    );
    expect(cut, `at ${String(width)} px`).toEqual([]);
  }
});

test("a toast stays clear of the phone sidebar's foot while the sidebar is open", async ({
  page,
  tasks,
}) => {
  test.skip(test.info().project.name !== "phone", "the phone layout");
  tasks.seed(DEMO_TASKS);
  await page.goto("/");
  const title = "Write onboarding checklist";
  await page
    .getByRole("region", { name: "Board" })
    .getByRole("article", { name: title })
    .getByRole("button", { name: title, exact: true })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete task" }).click();
  const toast = page.getByRole("status").filter({ hasText: "Task deleted." });
  await expect(toast).toBeVisible();

  await page.getByRole("button", { name: "Open navigation" }).click();
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  await expect(sidebar).toBeInViewport();
  await sidebar.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );
  const foot = sidebar.getByRole("button", { name: /new guest session/i });
  const card = toast.locator("xpath=..");
  const [toastBox, footBox] = await Promise.all([card.boundingBox(), foot.boundingBox()]);
  if (!toastBox || !footBox) throw new Error("the toast or the sidebar's foot has no box");
  expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(footBox.y);
});
