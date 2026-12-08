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
const lanes = (page: Page) => duePane(page).locator("[data-timeline-scroll]");
const maskOf = (locator: Locator) =>
  locator.evaluate((element) => getComputedStyle(element).maskImage);

test.describe("the Due ahead lanes", () => {
  test("fade only at an edge with more marks past it", async ({ page, tasks }) => {
    tasks.seed(dueToday(7));
    await page.goto("/");
    const scroller = lanes(page);
    await scroller.scrollIntoViewIfNeeded();
    await expect(duePane(page).getByRole("button", { name: /^PB-7 / })).toBeAttached();

    // It opens at the axis: more lanes above, none below.
    await expect(scroller).toHaveAttribute("data-more-above", "");
    await expect(scroller).not.toHaveAttribute("data-more-below");
    expect(await maskOf(scroller)).not.toBe("none");

    await scroller.evaluate((element) => {
      element.scrollTop = 0;
    });
    await expect(scroller).toHaveAttribute("data-more-below", "");
    await expect(scroller).not.toHaveAttribute("data-more-above");
    expect(await maskOf(scroller)).not.toBe("none");

    await scroller.evaluate((element) => {
      element.scrollTop = element.scrollHeight / 2 - element.clientHeight / 2;
    });
    await expect(scroller).toHaveAttribute("data-more-above", "");
    await expect(scroller).toHaveAttribute("data-more-below", "");
  });

  test("do not fade when every mark fits", async ({ page, tasks }) => {
    tasks.seed(dueToday(1));
    await page.goto("/");
    const scroller = lanes(page);
    await expect(duePane(page).getByRole("button", { name: /^PB-1 / })).toBeAttached();
    await expect(scroller).not.toHaveAttribute("data-more-above");
    await expect(scroller).not.toHaveAttribute("data-more-below");
    expect(await maskOf(scroller)).toBe("none");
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
