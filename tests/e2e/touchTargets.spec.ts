import type { Page } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { STORAGE_KEY, expect, test } from "./fixtures.ts";

/**
 * Controls let off both checks on a coarse pointer (a tap area of at least --target-touch, and no
 * tap area over a neighbour's), each with its reason. Matched against the accessible name.
 */
const ALLOWED: { name: RegExp; why: string }[] = [
  { name: /^Skip to content$/, why: "visually hidden until focused from the keyboard" },
  {
    name: /^Close navigation$/,
    why: "the scrim behind the open phone sidebar: it lies under the sidebar and takes taps beside it",
  },
  {
    name: /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, /,
    why: "calendar days touch each other, so each takes its own 32 px cell and no more",
  },
  {
    name: /^PB-\d+ /,
    why: "Due ahead marks stack one --timeline-lane apart, so each takes its own lane's height",
  },
];
const allowed = (name: string) => ALLOWED.some((entry) => entry.name.test(name));

const TOUCH = 44;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

/**
 * Every visible control, with the rectangle that takes a tap on it and the controls in its layer
 * whose tap rectangles overlap it.
 */
async function tapAreas(page: Page) {
  return page.evaluate(() => {
    const name = (el: Element) =>
      (el.getAttribute("aria-label") ?? el.textContent).trim().replace(/\s+/g, " ");
    const selector =
      'button, a[href], input:not([type="hidden"]), textarea, select, [role="option"], [role="menuitem"], [role="menuitemradio"], [role="radio"], [role="checkbox"]';
    type Rect = { left: number; right: number; top: number; bottom: number };
    const union = (one: Rect, two: Rect): Rect => ({
      left: Math.min(one.left, two.left),
      right: Math.max(one.right, two.right),
      top: Math.min(one.top, two.top),
      bottom: Math.max(one.bottom, two.bottom),
    });

    /**
     * An element's box, grown by any absolutely positioned pseudo-element: either a hit area
     * centred on it, or a cover stretched over a positioned ancestor (a card's title), which is
     * returned too.
     */
    const hit = (target: Element) => {
      let area: Rect = target.getBoundingClientRect();
      let cover: Element | null = null;
      for (const part of ["::before", "::after"]) {
        const pseudo = getComputedStyle(target, part);
        if (pseudo.content === "none" || pseudo.position !== "absolute") continue;
        const block =
          getComputedStyle(target).position === "static"
            ? (target as HTMLElement).offsetParent
            : target;
        if (!block) continue;
        const width = parseFloat(pseudo.width) || 0;
        const height = parseFloat(pseudo.height) || 0;
        const [shiftX = "0", shiftY = "0"] =
          pseudo.translate === "none" ? [] : pseudo.translate.split(" ");
        const shift = (value: string, size: number) =>
          value.endsWith("%") ? (parseFloat(value) / 100) * size : parseFloat(value) || 0;
        const origin = block.getBoundingClientRect();
        const left =
          origin.left + block.clientLeft + parseFloat(pseudo.left) + shift(shiftX, width);
        const top = origin.top + block.clientTop + parseFloat(pseudo.top) + shift(shiftY, height);
        area = union(area, { left, top, right: left + width, bottom: top + height });
        if (block !== target) cover = block;
      }
      return { area, cover };
    };

    const controls = Array.from(document.querySelectorAll<HTMLElement>(selector))
      .filter((el) => {
        const box = el.getBoundingClientRect();
        const onScreen =
          box.width > 0 &&
          box.bottom > 0 &&
          box.top < innerHeight &&
          box.right > 0 &&
          box.left < innerWidth;
        // Scrolled out of a clipping box (under a pinned footer, say) is out of reach too.
        let clipped = false;
        for (let up = el.parentElement; up && !clipped; up = up.parentElement) {
          if (getComputedStyle(up).overflowY === "visible") continue;
          const clip = up.getBoundingClientRect();
          clipped = box.bottom <= clip.top || box.top >= clip.bottom;
        }
        return (
          onScreen &&
          !clipped &&
          getComputedStyle(el).visibility !== "hidden" &&
          !el.closest("[inert], [aria-hidden='true']") &&
          !(el instanceof HTMLButtonElement && el.disabled)
        );
      })
      .map((el) => {
        // A field or box inside its label is tapped through the label.
        const label = el.closest("label");
        const own = hit(el);
        const outer = label ? hit(label) : own;
        return {
          el,
          target: label ?? el,
          area: union(own.area, outer.area),
          cover: own.cover ?? outer.cover,
          // The popup or page it sits in: a popover over the layer below is not a neighbour.
          layer: el.closest('[data-side], [role="dialog"], [role="menu"], [role="listbox"]'),
        };
      });

    return controls.map(({ el, target, area, cover, layer }) => {
      const related = (other: (typeof controls)[number]) =>
        other.target.contains(target) ||
        target.contains(other.target) ||
        // A cover lies under the controls inside what it covers, by design.
        other.cover?.contains(target) === true ||
        cover?.contains(other.target) === true;
      const overlaps = controls
        .filter(
          (other) =>
            other.el !== el &&
            other.layer === layer &&
            !related(other) &&
            Math.min(area.right, other.area.right) - Math.max(area.left, other.area.left) > 1 &&
            Math.min(area.bottom, other.area.bottom) - Math.max(area.top, other.area.top) > 1,
        )
        .map((other) => name(other.el).slice(0, 60));
      return {
        name: name(el).slice(0, 60),
        width: Math.round(area.right - area.left),
        height: Math.round(area.bottom - area.top),
        overlaps,
      };
    });
  });
}

async function expectTouchSized(page: Page, where: string) {
  // Read once a layer has finished growing in: mid-scale, its rows are smaller than they are.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== "running" ||
          animation.effect?.getComputedTiming().endTime === Infinity,
      ),
  );
  expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), "a touch screen").toBe(
    true,
  );
  const areas = (await tapAreas(page)).filter(({ name }) => !allowed(name));
  const small = areas.filter(({ width, height }) => width < TOUCH || height < TOUCH);
  expect.soft(small, `tap areas under ${String(TOUCH)} px on ${where}`).toEqual([]);
  // Each hit area stops at its share of the gap, so no tap lands on a neighbour.
  const crowded = areas
    .map((area) => ({ ...area, overlaps: area.overlaps.filter((other) => !allowed(other)) }))
    .filter(({ overlaps }) => overlaps.length > 0);
  expect.soft(crowded, `tap areas over a neighbour's on ${where}`).toEqual([]);
}

test.beforeEach(({ page, tasks }) => {
  test.skip(!(page.viewportSize() && test.info().project.use.hasTouch), "touch screens only");
  tasks.seed(DEMO_TASKS);
});

test("every control on the board, in the sidebar and in the command menu is a touch-sized target", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Board" })).toBeVisible();
  await expectTouchSized(page, "the board");
  await page.evaluate(() => {
    scrollTo(0, document.body.scrollHeight);
  });
  await expectTouchSized(page, "the board's foot");
  await page.evaluate(() => {
    scrollTo(0, 0);
  });

  if (isPhone(page)) {
    await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(page.getByRole("complementary", { name: "Sidebar" })).toBeInViewport();
    await expectTouchSized(page, "the sidebar");
    await page.keyboard.press("Escape");
  }

  await page.getByRole("button", { name: /Search tasks or run a command/ }).click();
  await expect(page.getByRole("dialog", { name: "Command menu" })).toBeVisible();
  await expectTouchSized(page, "the command menu");
});

test("every control in the task drawer and its popovers is a touch-sized target", async ({
  page,
  tasks,
}) => {
  const id = tasks.rows[0]?.id ?? "";
  tasks.seedSubtasks(id, [{ title: "Outline the steps", done: true }, { title: "Record" }]);
  tasks.seedComments(id, ["Looks good"]);
  tasks.seedMembers(["Ada Lee", "Bo Chen"]);
  tasks.seedLabels(["Bug", "Docs"]);
  await page.goto(`/?task=${id}`);
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("textbox", { name: "Title" })).toBeVisible();
  await expectTouchSized(page, "the drawer's top");
  await drawer.getByRole("textbox", { name: "Comment" }).scrollIntoViewIfNeeded();
  await expectTouchSized(page, "the drawer's foot");

  await drawer.getByRole("button", { name: /^Status:/ }).click();
  const menu = page.getByRole("menu", { name: "Status" });
  await expect(menu).toBeVisible();
  await expectTouchSized(page, "the status menu");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  await drawer.getByRole("button", { name: /^Due date/ }).click();
  const calendar = page.getByRole("dialog", { name: "Choose a due date" });
  await expect(calendar).toBeVisible();
  await expectTouchSized(page, "the date popover");
  await page.keyboard.press("Escape");
  await expect(calendar).toBeHidden();

  await drawer.getByRole("combobox", { name: /^Assignees:/ }).click();
  const search = page.getByRole("combobox", { name: "Search assignees" });
  // Escape reaches the picker only once its search holds focus.
  await expect(search).toBeFocused();
  await expectTouchSized(page, "the assignee picker");
  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();

  await drawer.getByRole("button", { name: "Edit labels" }).click();
  await expect(page.getByRole("dialog", { name: /labels/i })).toBeVisible();
  await expectTouchSized(page, "the label editor");
});

test("every control on Sign in, the session confirmation and the second-tab card is a touch-sized target", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Board" })).toBeVisible();
  if (isPhone(page)) await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: /Start a new guest session/ }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expectTouchSized(page, "the session confirmation");
  await page.keyboard.press("Escape");

  // Another tab ends the session: this one shows its card, then Sign in.
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.getByRole("heading", { level: 1, name: "Board" })).toBeVisible();
  await other.evaluate((key) => {
    localStorage.removeItem(key);
    localStorage.setItem("playbook:session-ended", "1");
  }, STORAGE_KEY);
  await expect(page.getByRole("alert")).toContainText("Guest session ended");
  await expectTouchSized(page, "the second-tab card");

  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Playbook" })).toBeVisible();
  await expectTouchSized(page, "Sign in");
});
