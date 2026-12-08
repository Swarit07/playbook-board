import type { Locator, Page } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { expect, test } from "./fixtures.ts";

/** Phone and tablet: a touch screen, whose coarse pointer has no hover. */
const isTouch = () => test.info().project.use.hasTouch === true;
const board = (page: Page) => page.getByRole("region", { name: "Board" });
const column = (page: Page, name: string) =>
  board(page).getByRole("region", { name: new RegExp(`^${name}, \\d+ tasks?$`) });
const card = (page: Page, title: string) => board(page).getByRole("article", { name: title });
const cardTitle = (page: Page, title: string) =>
  card(page, title).getByRole("button", { name: title, exact: true });
const drawer = (page: Page) => page.getByRole("dialog");
const TITLE = "Write onboarding checklist";

/** A custom property as the element resolves it. */
const token = (locator: Locator, name: string) =>
  locator.evaluate(
    (element, property) => getComputedStyle(element).getPropertyValue(property).trim(),
    name,
  );

/** A computed style of an element or one of its pseudo-elements. */
const styleOf = (locator: Locator, property: string, pseudo: string | null = null) =>
  locator.evaluate(
    (element, [name, part]) => getComputedStyle(element, part).getPropertyValue(name),
    [property, pseudo] as const,
  );

const seconds = (value: string) => Math.max(...value.split(",").map((part) => parseFloat(part)));

/** dnd kit starts listening for arrow keys one timer tick after a lift. */
async function afterLift(page: Page) {
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

test.beforeEach(({ tasks }) => {
  tasks.seed(DEMO_TASKS);
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("nothing slides, rises, scales, sweeps or shimmers, and everything still works", async ({
    page,
    tasks,
  }) => {
    const held = tasks.holdNextLoad();
    await page.goto("/");
    // The loading skeleton is static.
    const shimmer = page.locator(".skeleton-shimmer").first();
    await expect(shimmer).toBeAttached();
    expect(await styleOf(shimmer, "animation-name")).toBe("none");
    held.release();
    await expect(column(page, "To Do")).toBeVisible();

    const root = page.locator("html");
    // Distances and durations are zero, and a press does not scale.
    expect(parseFloat(await token(root, "--press-scale"))).toBe(1);
    for (const name of [
      "--rise-popover",
      "--slide-drawer",
      "--duration-drop",
      "--duration-sidebar",
      "--duration-rim",
      "--duration-toast-exit",
    ]) {
      expect(parseFloat(await token(root, name)), name).toBe(0);
    }
    // Anchored layers appear without growing.
    expect(parseFloat(await token(root, "--scale-popover"))).toBe(1);

    // A card moves by keyboard and lands at once: no neighbour slide, no settle.
    await cardTitle(page, TITLE).focus();
    await page.keyboard.press("Space");
    await afterLift(page);
    await page.keyboard.press("ArrowRight");
    const neighbour = page.locator("[data-task-id]").first();
    expect(seconds(await styleOf(neighbour.locator(".."), "transition-duration"))).toBe(0);
    await page.keyboard.press("Space");
    await expect(column(page, "In Progress").getByRole("article", { name: TITLE })).toBeVisible();
    await expect(cardTitle(page, TITLE)).toBeFocused();

    // The drawer opens without sliding, with focus inside it.
    await cardTitle(page, TITLE).click();
    await expect(drawer(page)).toBeVisible();
    await expect(drawer(page).getByRole("textbox", { name: "Title" })).toBeFocused();
    expect(["none", "0px"]).toContain(await styleOf(drawer(page), "translate"));

    // The status menu opens without its rim sweep.
    await drawer(page)
      .getByRole("button", { name: /^Status:/ })
      .click();
    const menu = page.getByRole("menu", { name: "Status" });
    await expect(menu).toBeVisible();
    expect(await styleOf(menu, "display", "::after")).toBe("none");
    expect(["none", "1"]).toContain(await styleOf(menu, "scale"));
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(drawer(page)).toHaveCount(0);

    // The command menu too.
    await page.keyboard.press("ControlOrMeta+k");
    const commands = page.getByRole("dialog", { name: /command/i });
    await expect(commands).toBeVisible();
    // It never animates, reduced motion or not.
    expect(await styleOf(commands, "transition-duration")).toBe("0s");
    expect(await styleOf(commands, "animation-name", "::after")).toBe("none");
    await page.keyboard.press("Escape");

    // A toast still shows.
    await cardTitle(page, TITLE).click();
    await drawer(page).getByRole("button", { name: "Delete task" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Task deleted." })).toBeVisible();

    // No pointer-following light.
    await page.mouse.move(10, 10);
    const other = card(page, "Draft release notes");
    const box = await other.boundingBox();
    if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    await expect(page.locator("[data-edge-lit]")).toHaveCount(0);
  });

  test("the phone sidebar opens and closes without sliding", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 768, "the phone layout");
    await page.goto("/");
    await expect(column(page, "To Do")).toBeVisible();
    const sidebar = page.getByRole("complementary", { name: "Sidebar" });
    expect(seconds(await styleOf(sidebar, "transition-duration"))).toBe(0);
    await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(sidebar).toBeInViewport();
    expect(seconds(await styleOf(sidebar, "transition-duration"))).toBe(0);
  });

  test("Insights widgets fade in without rising, and bars appear at full size", async ({
    page,
  }) => {
    await page.goto("/insights");
    const widget = page.locator("[data-widget]").first();
    await expect(widget).toBeVisible();
    expect(parseFloat(await token(widget, "--rise-entrance"))).toBe(0);
    expect(parseFloat(await token(widget, "--stagger-entrance"))).toBe(0);
    const bar = page.locator(".insights-grow-x, .insights-grow-y").first();
    await expect(bar).toBeAttached();
    expect(seconds(await styleOf(bar, "animation-duration"))).toBe(0);
  });
});

test.describe("the cursor edge light", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(column(page, "To Do")).toBeVisible();
  });

  const hover = async (page: Page, target: Locator) => {
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error("not on screen");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 2 });
  };
  /** The light's opacity once its fade has finished, never a value part-way through it. */
  const glow = async (target: Locator) => {
    await target.evaluate((element) =>
      Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
    );
    return styleOf(target, "opacity", "::before");
  };

  test("lights only the card under the pointer, and follows it", async ({ page }) => {
    test.skip(isTouch(), "a touch screen has no hover");
    const target = card(page, TITLE);
    await hover(page, target);
    await expect(target).toHaveAttribute("data-edge-lit", "");
    await expect(page.locator("[data-edge-lit]")).toHaveCount(1);
    await expect.poll(() => glow(target)).toBe("1");
    expect(await token(target, "--edge-x")).toMatch(/px$/);

    await hover(page, card(page, "Draft release notes"));
    await expect(target).not.toHaveAttribute("data-edge-lit");
    await expect(page.locator("[data-edge-lit]")).toHaveCount(1);
  });

  test("gives way to the focus ring and to any drag", async ({ page }) => {
    test.skip(isTouch(), "a touch screen has no hover");
    const target = card(page, TITLE);
    await hover(page, target);
    await expect.poll(() => glow(target)).toBe("1");
    await cardTitle(page, TITLE).focus();
    await expect.poll(() => glow(target)).toBe("0");
    await page.locator("body").focus();

    // A keyboard drag of another card dims the light on every card.
    await hover(page, target);
    await cardTitle(page, "Draft release notes").focus();
    await page.keyboard.press("Space");
    await afterLift(page);
    await expect(page.locator("[data-drag-source]")).toHaveCount(1);
    // The pointer comes back over the card mid-drag: it is marked, yet stays dark.
    await page.mouse.move(0, 0);
    await hover(page, target);
    await expect(target).toHaveAttribute("data-edge-lit", "");
    await expect.poll(() => glow(target)).toBe("0");
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-drag-source]")).toHaveCount(0);
  });

  test("is never shown on a touch screen", async ({ page }) => {
    test.skip(!isTouch(), "runs on the touch projects");
    await hover(page, card(page, TITLE));
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    await expect(page.locator("[data-edge-lit]")).toHaveCount(0);
  });
});

test("every glass surface has a solid fallback where backdrop-filter is unsupported", async ({
  page,
}) => {
  test.skip(test.info().project.name !== "desktop", "the stylesheet is the same on every project");
  await page.goto("/");
  await expect(column(page, "To Do")).toBeVisible();
  const report = await page.evaluate(() => {
    const glass: { selector: string; guarded: boolean }[] = [];
    const fallbacks = new Map<string, string>();
    const walk = (rules: CSSRuleList, supports: string | null) => {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSSupportsRule) {
          walk(rule.cssRules, rule.conditionText);
        } else if (rule instanceof CSSStyleRule) {
          // The build adds the prefixed property to each condition.
          if (supports?.startsWith("not") && supports.includes("backdrop-filter")) {
            fallbacks.set(rule.selectorText, rule.style.getPropertyValue("background"));
          } else if (
            /var\(--[a-z]+-backdrop\)/.test(rule.style.getPropertyValue("backdrop-filter"))
          ) {
            glass.push({
              selector: rule.selectorText,
              guarded: supports?.startsWith("((") === true && supports.includes("backdrop-filter"),
            });
          }
          walk(rule.cssRules, supports);
        } else if ("cssRules" in rule) {
          walk((rule as CSSGroupingRule).cssRules, supports);
        }
      }
    };
    for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules, null);
    return { glass, fallbacks: Object.fromEntries(fallbacks) };
  });

  // The glass classes are solid without blur.
  expect(report.fallbacks).toEqual({
    ".surface-pane": "var(--pane-fallback)",
    ".surface-header": "var(--header-fallback)",
    ".surface-float": "var(--float-fallback)",
  });
  // Any other glass is solid first and turns glass only where the blur is supported.
  for (const { selector, guarded } of report.glass) {
    expect(guarded || selector in report.fallbacks, selector).toBe(true);
  }
  expect(report.glass.length).toBeGreaterThan(3);
});
