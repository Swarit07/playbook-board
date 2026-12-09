import type { Locator, Page } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { expect, test } from "./fixtures.ts";

/*
 * How the app feels, read from computed styles: the easing curves, where layers grow from, what
 * does not animate, the press on every pressable, hover only where the device hovers, the toast
 * fading out, and what keeps the layout from moving.
 */

const STRONG_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const STRONG_IN_OUT = "cubic-bezier(0.77, 0, 0.175, 1)";

const isDesktop = () => test.info().project.name === "desktop";
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;
const board = (page: Page) => page.getByRole("region", { name: "Board", exact: true });
const card = (page: Page, title: string) => board(page).getByRole("article", { name: title });
const cardTitle = (page: Page, title: string) =>
  card(page, title).getByRole("button", { name: title, exact: true });

const styleOf = (locator: Locator, property: string, pseudo: string | null = null) =>
  locator.evaluate(
    (element, [name, part]) => getComputedStyle(element, part).getPropertyValue(name).trim(),
    [property, pseudo] as const,
  );
/** The numbers in a timing function, so ".23" and "0.23" compare equal. */
const curve = (value: string) => (value.match(/-?\d*\.?\d+/g) ?? []).map(Number);

/**
 * Whether an element's transform origin is the point Base UI computed at its trigger: the
 * `--transform-origin` it set, with percentages resolved against the element's own size.
 */
const growsFromTrigger = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    const resolve = (part: string, size: number) =>
      part.endsWith("%") ? (parseFloat(part) / 100) * size : parseFloat(part);
    const [x = "", y = ""] = style.getPropertyValue("--transform-origin").trim().split(/\s+/);
    const [ox = "", oy = ""] = style.transformOrigin.split(/\s+/);
    const box = element.getBoundingClientRect();
    return (
      x !== "" &&
      Math.abs(resolve(x, box.width) - parseFloat(ox)) < 1 &&
      Math.abs(resolve(y, box.height) - parseFloat(oy)) < 1
    );
  });

/** The longest of a list of times, in seconds, whether written in s or ms. */
const seconds = (value: string) =>
  Math.max(
    ...value
      .split(",")
      .map((part) => (part.trim().endsWith("ms") ? parseFloat(part) / 1000 : parseFloat(part))),
  );

/** dnd kit starts listening for arrow keys one timer tick after a lift. */
const afterLift = (page: Page) =>
  page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));

/**
 * Forces `:active` on `target` through the browser's protocol, as a held press would, and expects
 * it to settle at the press scale on the strong ease-out. Forcing the state reads the style
 * itself, without a click firing or a focus trap handling the press.
 */
async function expectPressScale(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  const marker = `press-${String(Math.random()).slice(2)}`;
  await target.evaluate((element, id) => {
    element.setAttribute("data-press-probe", id);
  }, marker);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
  const { nodeId } = await cdp.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: `[data-press-probe="${marker}"]`,
  });
  await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["active"] });
  await expect
    .poll(() => styleOf(target, "transform"), { message: "scaled while pressed" })
    .toBe("matrix(0.97, 0, 0, 0.97, 0, 0)");
  expect(curve(await styleOf(target, "transition-timing-function"))).toEqual(curve(STRONG_OUT));
  await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
  await cdp.detach();
}

test.beforeEach(({ tasks }) => {
  tasks.seed(DEMO_TASKS);
});

test("the easing and timing tokens are the ones the motion rules name", async ({ page }) => {
  await page.goto("/");
  await expect(board(page)).toBeVisible();
  const root = page.locator("html");
  expect(curve(await styleOf(root, "--ease-out"))).toEqual(curve(STRONG_OUT));
  expect(curve(await styleOf(root, "--ease-in-out"))).toEqual(curve(STRONG_IN_OUT));
  expect(seconds(await styleOf(root, "--duration-entrance"))).toBeCloseTo(0.3);
  expect(seconds(await styleOf(root, "--stagger-entrance"))).toBeCloseTo(0.03);
  expect(seconds(await styleOf(root, "--duration-bars"))).toBeCloseTo(0.6);
  // The press answers at once, on the strong ease-out.
  const control = page.getByRole("banner").getByRole("button", { name: /Search tasks/ });
  expect(curve(await styleOf(control, "transition-timing-function"))).toEqual(curve(STRONG_OUT));
});

test("the status menu grows from its trigger, not by a fixed rise", async ({ page }) => {
  await page.goto("/");
  await cardTitle(page, "Draft release notes").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Status:/ })
    .click();
  const menu = page.getByRole("menu", { name: "Status" });
  await expect(menu).toBeVisible();
  // For its first frame the menu library sets `transition: none` inline, so the open state
  // applies without a jump; the menu's own transition is read once that frame has passed.
  await expect(menu).not.toHaveAttribute("data-starting-style");
  expect(await growsFromTrigger(menu)).toBe(true);
  const properties = await styleOf(menu, "transition-property");
  expect(properties).toContain("scale");
  expect(properties).not.toContain("translate");
  expect(curve(await styleOf(menu, "transition-timing-function"))).toEqual(curve(STRONG_OUT));
});

test("the date popover and the assignee picker grow from their triggers too", async ({ page }) => {
  await page.goto("/");
  await cardTitle(page, "Draft release notes").click();
  const drawer = page.getByRole("dialog", { name: "Draft release notes" });
  await drawer.getByRole("button", { name: /^Due date:/ }).click();
  const calendar = page.getByRole("dialog", { name: "Choose a due date" });
  await expect(calendar).toBeVisible();
  expect(await growsFromTrigger(calendar)).toBe(true);
  await page.keyboard.press("Escape");
  await drawer.getByRole("combobox", { name: /^Assignees:/ }).click();
  const search = page.getByRole("combobox", { name: "Search assignees" });
  await expect(search).toBeVisible();
  const popup = search.locator("xpath=..");
  expect(await growsFromTrigger(popup)).toBe(true);
});

test("the command menu appears and closes with no motion and no sweep", async ({ page }) => {
  await page.goto("/");
  await expect(board(page)).toBeVisible();
  await page
    .getByRole("banner")
    .getByRole("button", { name: /Search tasks/ })
    .click();
  const menu = page.getByRole("dialog", { name: "Command menu" });
  await expect(menu).toBeVisible();
  expect(seconds(await styleOf(menu, "transition-duration"))).toBe(0);
  expect(await styleOf(menu, "animation-name", "::after")).toBe("none");
  // ⌘K from its own search closes it.
  await page.keyboard.press("ControlOrMeta+k");
  await expect(menu).toHaveCount(0);
});

test("an Insights widget moved by keyboard steps with no glide", async ({ page }) => {
  await page.goto("/insights");
  const grip = page.getByRole("button", { name: /^Move .* widget$/ }).first();
  await expect(grip).toBeVisible();
  await grip.focus();
  await page.keyboard.press("Space");
  await afterLift(page);
  await page.keyboard.press("ArrowRight");
  const gliding = await page.locator("[data-widget]").evaluateAll(
    (widgets) =>
      widgets.filter((widget) =>
        getComputedStyle(widget)
          .transitionDuration.split(",")
          .some((part) => parseFloat(part) > 0),
      ).length,
  );
  expect(gliding).toBe(0);
  await page.keyboard.press("Escape");
});

test("hover fills apply only where the device hovers", async ({ page }) => {
  await page.goto("/");
  await expect(board(page)).toBeVisible();
  const wrapped = await page.evaluate(() => {
    const found: string[] = [];
    const walk = (rules: CSSRuleList, media: string) => {
      for (const rule of rules) {
        if (rule instanceof CSSMediaRule) walk(rule.cssRules, `${media} ${rule.conditionText}`);
        else if ("cssRules" in rule) walk((rule as CSSGroupingRule).cssRules, media);
        if (rule instanceof CSSStyleRule && rule.selectorText.includes(".control:hover")) {
          found.push(media.trim());
        }
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules, "");
    return found;
  });
  expect(wrapped.length).toBeGreaterThan(0);
  for (const media of wrapped) expect(media).toContain("(hover: hover)");
});

test.describe("every pressable answers a press", () => {
  test.skip(() => !isDesktop(), "the same rule on every size; one is enough");

  test("New task, a card's move arrow, a colour swatch and a label tile", async ({
    page,
    tasks,
  }) => {
    const [docs] = tasks.seedLabels(["Docs"]);
    const task = tasks.rows.find((row) => row.title === "Draft release notes");
    if (docs && task) tasks.taskLabels.push({ task_id: task.id, ref_id: docs, user_id: "any" });
    await page.goto("/");
    await expect(cardTitle(page, "Draft release notes")).toBeVisible();
    await expectPressScale(
      page,
      page.getByRole("banner").getByRole("button", { name: "New task", exact: true }),
    );
    await expectPressScale(
      page,
      card(page, "Draft release notes").getByRole("button", { name: /^Move .* right to/ }),
    );
    await expectPressScale(page, page.getByRole("button", { name: /^Docs, 1 \(task\)/ }));
    const sidebar = page.getByRole("complementary", { name: "Sidebar" });
    await expectPressScale(page, sidebar.getByRole("radio").first());
  });

  test("the toast's Undo and dismiss", async ({ page }) => {
    await page.goto("/");
    await cardTitle(page, "Draft release notes").click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete task" }).click();
    await expectPressScale(page, page.getByRole("button", { name: "Undo" }));
    await expectPressScale(page, page.getByRole("button", { name: "Dismiss notification" }));
  });
});

test("a dismissed toast fades out, silent and out of reach, then goes", async ({ page }) => {
  await page.goto("/");
  await cardTitle(page, "Draft release notes").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete task" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
  // Read the toast the moment it starts leaving: the fade is short, and a slow run could miss it.
  await page.evaluate(() => {
    const record = window as unknown as { leavingToast?: Record<string, string | boolean> };
    new MutationObserver((_, observer) => {
      const element = document.querySelector("[data-leaving]");
      if (!(element instanceof HTMLElement)) return;
      const style = getComputedStyle(element);
      record.leavingToast = {
        ariaHidden: element.getAttribute("aria-hidden") ?? "",
        inert: element.inert,
        role: element.getAttribute("role") ?? "",
        duration: style.transitionDuration,
      };
      observer.disconnect();
    }).observe(document.body, { subtree: true, attributes: true, childList: true });
  });
  await page.getByRole("button", { name: "Dismiss notification" }).click();
  const leaving = await page.waitForFunction(
    () => (window as unknown as { leavingToast?: unknown }).leavingToast,
  );
  const state = (await leaving.jsonValue()) as Record<string, string | boolean>;
  expect(state).toMatchObject({ ariaHidden: "true", inert: true, role: "" });
  expect(seconds(String(state.duration))).toBeCloseTo(0.15);
  await expect(page.locator("[data-leaving]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
});

test("the desktop sidebar collapses without animating its width", async ({ page }) => {
  test.skip(isPhone(page), "the phone sidebar slides instead");
  await page.goto("/");
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  await expect(sidebar).toBeVisible();
  expect(await styleOf(sidebar, "transition-property")).not.toContain("width");
});

test("fallback fonts are sized to Geist, and the scrollbar's room is kept", async ({ page }) => {
  await page.goto("/");
  await expect(board(page)).toBeVisible();
  // Read from the @font-face rules: the fallback faces load from the device, never the network.
  const faces = await page.evaluate(() => {
    const found: { family: string; sizeAdjust: string; ascent: string; src: string }[] = [];
    const walk = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof CSSFontFaceRule) {
          found.push({
            family: rule.style.getPropertyValue("font-family").replaceAll('"', ""),
            sizeAdjust: rule.style.getPropertyValue("size-adjust"),
            ascent: rule.style.getPropertyValue("ascent-override"),
            src: rule.style.getPropertyValue("src"),
          });
        } else if ("cssRules" in rule) walk((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    return found;
  });
  const fallback = faces.find((face) => face.family === "Geist Fallback");
  expect(fallback).toMatchObject({ sizeAdjust: "102.21%", ascent: "98.33%" });
  expect(fallback?.src).toMatch(/^local\(/);
  expect(faces.some((face) => face.family === "Geist Mono Fallback")).toBe(true);
  const root = page.locator("html");
  expect(await styleOf(root, "font-family")).toMatch(/^Geist, "Geist Fallback"/);
  expect(await styleOf(root, "scrollbar-gutter")).toBe("stable");
});
