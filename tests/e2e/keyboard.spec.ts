import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const TITLE = "Write the keyboard guide";

/*
 * The whole app by keyboard alone: no clicks, no programmatic focus. Each step moves with the keys
 * a person would press, then checks where focus is and that it can be seen: a 2 px ring on the
 * element or its ring layer, a text field's own focus edge, or a menu row's highlight, inside the
 * viewport and not covered by anything, the sticky top bar included.
 */

/** Presses Tab (or Shift+Tab) until `target` has focus, failing after `max` presses. */
async function tabTo(
  page: Page,
  target: Locator,
  { back = false, max = 60 } = {},
): Promise<number> {
  for (let presses = 0; presses <= max; presses += 1) {
    const here =
      (await target.count()) === 1 &&
      (await target.evaluate((element) => element === document.activeElement));
    if (here) return presses;
    await page.keyboard.press(back ? "Shift+Tab" : "Tab");
  }
  await expect(target, `reached within ${String(max)} presses`).toBeFocused();
  return max;
}

/** How the focused element shows its focus, and whether it is on screen. */
async function focusShown(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement) || element === document.body) return { kind: "none" };
    const probe = document.createElement("div");
    probe.style.color = "var(--accent-tint-ring)";
    document.body.append(probe);
    const fieldEdge = getComputedStyle(probe).color;
    probe.remove();
    const ring = (style: CSSStyleDeclaration) =>
      style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2;

    let kind = "";
    if (ring(getComputedStyle(element))) kind = "ring";
    else if (ring(getComputedStyle(element, "::after"))) kind = "ring";
    else if (getComputedStyle(element).borderTopColor === fieldEdge) kind = "field edge";
    // A field inside a wrapper is ringed on the wrapper; older fields use a thinner edge there.
    for (let up = element.parentElement, depth = 0; !kind && up && depth < 3; depth += 1) {
      if (ring(getComputedStyle(up))) kind = "ring";
      else if (getComputedStyle(up).boxShadow.includes(fieldEdge)) kind = "field edge";
      up = up.parentElement;
    }
    if (!kind) {
      // A menu row, or a combobox's active option, shows the keyboard's place by its background.
      const activeId = element.getAttribute("aria-activedescendant");
      const row = activeId ? document.getElementById(activeId) : element;
      const lit =
        row !== null &&
        (row.hasAttribute("data-highlighted") || row.getAttribute("aria-selected") === "true") &&
        getComputedStyle(row).backgroundColor !== "rgba(0, 0, 0, 0)";
      if (lit) kind = "highlight";
    }
    // In the viewport, and not covered: the topmost element at its centre is it or inside it.
    const box = element.getBoundingClientRect();
    const x = Math.min(Math.max(box.left + box.width / 2, 0), innerWidth - 1);
    const y = Math.min(Math.max(box.top + box.height / 2, 0), innerHeight - 1);
    const top = document.elementFromPoint(x, y);
    const inView =
      box.width > 0 &&
      box.bottom > 0 &&
      box.top < innerHeight &&
      box.right > 0 &&
      box.left < innerWidth &&
      top !== null &&
      (element.contains(top) || top.contains(element));
    return { kind: kind || "unseen", inView };
  });
}

/** Focus is somewhere that can be seen, after the focused control went away. */
async function expectFocusSomewhere(page: Page, kinds = /^(ring|field edge|highlight)$/) {
  // Polled: a drop or a closing layer may still be moving when the key is released.
  await expect
    .poll(() => focusShown(page), { message: "focus is drawn and in view" })
    .toEqual({ kind: expect.stringMatching(kinds), inView: true });
}

/** A text field with focus, drawn with the 2 px ring, on it or on its wrapper. */
async function expectRingedField(page: Page, target: Locator) {
  await expect(target).toBeFocused();
  await expectFocusSomewhere(page, /^ring$/);
}

/** Lets a keyboard lift settle before the next key, as a person's next press would. */
async function afterLift(page: Page) {
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

const board = (page: Page) => page.getByRole("region", { name: "Board", exact: true });
const column = (page: Page, name: string) =>
  board(page).getByRole("region", { name: new RegExp(`^${name}, \\d+ tasks?$`) });
const cardTitle = (page: Page, title: string) =>
  board(page)
    .getByRole("article", { name: title })
    .getByRole("button", { name: title, exact: true });

/** Focus is on `target`, drawn so it can be seen, and on screen. */
async function expectFocus(page: Page, target: Locator) {
  await expect(target).toBeFocused();
  await expectFocusSomewhere(page);
}

test("the whole app works from the keyboard, with focus always visible", async ({
  page,
  tasks,
}) => {
  test.skip(
    test.info().project.name !== "desktop",
    "one keyboard path; the layouts have their own",
  );
  test.setTimeout(120_000);
  tasks.rows.length = 0;
  await page.goto("/");
  const main = page.getByRole("main");

  await test.step("a first visit loads the sample board", async () => {
    const load = page.getByRole("button", { name: "Load sample board" });
    await expect(load).toBeVisible();
    // A fresh page: the browser reads it, and the first Tab is the skip link.
    await page.keyboard.press("Tab");
    await expectFocus(page, page.getByRole("link", { name: "Skip to content" }));
    await tabTo(page, load);
    await expectFocus(page, load);
    await page.keyboard.press("Enter");
    // The button goes with the empty board, so focus moves to the first card.
    const first = main.getByRole("article").first();
    await expect(first).toBeVisible();
    await expectFocus(page, first.locator("[data-open]"));
  });

  await test.step("New task opens a drawer with its title ready", async () => {
    const create = page.getByRole("banner").getByRole("button", { name: "New task" });
    await tabTo(page, create, { back: true });
    await expectFocus(page, create);
    await page.keyboard.press("Enter");
    const title = page.getByRole("dialog").getByRole("textbox", { name: "Title" });
    await expectRingedField(page, title);
  });

  const drawer = page.getByRole("dialog", { name: TITLE });
  const field = (name: string) => drawer.getByRole("textbox", { name });

  await test.step("every field of the task is edited", async () => {
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(TITLE);
    await page.keyboard.press("Enter");
    await expectRingedField(page, field("Title"));

    await page.keyboard.press("Tab");
    await expectFocus(page, drawer.getByRole("button", { name: "Status: To Do" }));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menu", { name: "Status" })).toBeVisible();
    await expectFocus(page, page.getByRole("menuitemradio", { name: "To Do" }));
    await page.keyboard.press("ArrowDown");
    await expectFocus(page, page.getByRole("menuitemradio", { name: "In Progress" }));
    await page.keyboard.press("Enter");
    await expectFocus(page, drawer.getByRole("button", { name: "Status: In Progress" }));

    await page.keyboard.press("Tab");
    const priority = drawer.getByRole("radiogroup", { name: "Priority" });
    await expectFocus(page, priority.getByRole("radio", { name: "Medium" }));
    await page.keyboard.press("ArrowRight");
    await expectFocus(page, priority.getByRole("radio", { name: "High" }));
    await expect(priority.getByRole("radio", { name: "High" })).toBeChecked();

    await page.keyboard.press("Tab");
    await expectFocus(page, drawer.getByRole("button", { name: "Due date: none" }));
    await page.keyboard.press("Enter");
    const calendar = page.getByRole("dialog", { name: "Choose a due date" });
    await expect(calendar).toBeVisible();
    await expectFocus(page, calendar.getByRole("gridcell").locator("[tabindex='0']"));
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(calendar).toBeHidden();
    await expectFocus(page, drawer.getByRole("button", { name: /^Due date: (?!none)/ }));

    for (const [picker, search, name] of [
      ["Assignees", "Search assignees", "Ada Keys"],
      ["Labels", "Search labels", "Keyboard"],
    ] as const) {
      await page.keyboard.press("Tab");
      const trigger = drawer.getByRole("combobox", { name: `${picker}: none` });
      await expectFocus(page, trigger);
      await page.keyboard.press("ArrowDown");
      await expectFocus(page, page.getByRole("combobox", { name: search }));
      // Nothing matches yet, so the one choice creates it. The picker stays open for more.
      await page.keyboard.type(name);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(drawer.getByRole("combobox", { name: `${picker}: ${name}` })).toBeVisible();
      await page.keyboard.press("Escape");
      await expectFocus(page, drawer.getByRole("combobox", { name: `${picker}: ${name}` }));
    }

    await tabTo(page, field("Description"), { max: 3 });
    await expectFocus(page, field("Description"));
    await page.keyboard.type("Every step by keyboard.");
    await page.keyboard.press("Tab");
    await expectRingedField(page, field("New subtask"));
    await expect(field("Description")).toHaveValue("Every step by keyboard.");
  });

  await test.step("subtasks are added, checked, reordered and removed", async () => {
    for (const step of ["Outline", "Draft", "Spare"]) {
      await page.keyboard.type(step);
      await page.keyboard.press("Enter");
      await expectRingedField(page, field("New subtask"));
    }
    const list = drawer.getByRole("region", { name: "Subtasks" }).getByRole("list");
    await expect(list.getByRole("checkbox")).toHaveCount(3);

    const outline = list.getByRole("checkbox", { name: "Outline" });
    await tabTo(page, outline, { back: true, max: 15 });
    await expectFocus(page, outline);
    await page.keyboard.press("Space");
    await expect(outline).toBeChecked();

    const grip = drawer.getByRole("button", { name: "Reorder Draft" });
    await tabTo(page, grip, { max: 10 });
    await expectFocus(page, grip);
    await page.keyboard.press("Space");
    await afterLift(page);
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Space");
    await expect(list.getByRole("listitem")).toContainText(["Draft", "Outline", "Spare"]);
    await expectFocus(page, grip);

    await tabTo(page, drawer.getByRole("button", { name: "Remove Spare" }), { max: 15 });
    await page.keyboard.press("Enter");
    await expect(list.getByRole("checkbox")).toHaveCount(2);
    await expectFocusSomewhere(page);
  });

  await test.step("a comment is sent and the drawer closes onto its card", async () => {
    const composer = field("Comment");
    await tabTo(page, composer, { max: 20 });
    await expectFocus(page, composer);
    await page.keyboard.type("Checked every control by keyboard.");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(
      drawer
        .getByRole("list", { name: "Comments" })
        .getByText("Checked every control by keyboard."),
    ).toBeVisible();
    await expectFocus(page, composer);

    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expectFocus(page, cardTitle(page, TITLE));
  });

  await test.step("the card moves to another column, then within it", async () => {
    await page.keyboard.press("Space");
    await afterLift(page);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await expect(column(page, "In Review").getByRole("article", { name: TITLE })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: /^Moved / })).toContainText(
      `Moved ${TITLE} to In Review`,
    );
    await expectFocus(page, cardTitle(page, TITLE));

    const order = column(page, "In Review").getByRole("heading", { level: 3 });
    const before = await order.allTextContents();
    await page.keyboard.press("Space");
    await afterLift(page);
    await page.keyboard.press(before[0] === TITLE ? "ArrowDown" : "ArrowUp");
    await page.keyboard.press("Space");
    await expect(order).not.toHaveText(before);
    await expectFocus(page, cardTitle(page, TITLE));
  });

  await test.step("the board filters by text and by a quick filter, then clears", async () => {
    const text = board(page).getByRole("searchbox", { name: "Filter by title" });
    await tabTo(page, text, { back: true });
    await expectRingedField(page, text);
    await page.keyboard.type("keyboard guide");
    await expect(board(page).getByRole("article")).toHaveCount(1);

    // The quick filters come first in the bar.
    const all = board(page).getByRole("radio", { name: /^All, / });
    await tabTo(page, all, { back: true, max: 5 });
    await expectFocus(page, all);
    await page.keyboard.press("ArrowRight");
    const urgent = board(page).getByRole("radio", { name: /^Urgent and high, / });
    await expectFocus(page, urgent);
    await expect(urgent).toBeChecked();
    await expect(board(page).getByRole("article")).toHaveCount(1);

    const clear = board(page).getByRole("button", { name: "Clear filters" });
    await tabTo(page, clear, { max: 15 });
    await expectFocus(page, clear);
    await page.keyboard.press("Enter");
    await expect(board(page).getByRole("article").nth(1)).toBeVisible();
    // Clear goes with the filters, so focus moves to the emptied title filter.
    await expectRingedField(page, text);
    await expect(text).toHaveValue("");
  });

  await test.step("the command menu runs an action, a quick answer and a go to", async () => {
    const input = page.getByRole("combobox", { name: "Search tasks or run a command" });

    // Cmd or Ctrl+K waits while typing in a field, so from the filter it is the top bar's button.
    const search = page
      .getByRole("banner")
      .getByRole("button", { name: "Search tasks or run a command" });
    await tabTo(page, search, { back: true });
    await expectFocus(page, search);
    await page.keyboard.press("Enter");
    await expectRingedField(page, input);
    await page.keyboard.type("Show urgent");
    await page.keyboard.press("Enter");
    await expect(input).toBeHidden();
    await expect(board(page).getByRole("radio", { name: /^Urgent and high, / })).toBeChecked();
    await expectFocusSomewhere(page);

    await page.keyboard.press("ControlOrMeta+k");
    await expect(input).toBeFocused();
    await page.keyboard.type("What is overdue");
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("dialog", { name: "Command menu" }).getByRole("status"),
    ).toContainText(/overdue/);
    await expectFocusSomewhere(page);
    // Escape steps back: the answer, then the query, then the menu.
    await page.keyboard.press("Escape");
    await expect(input).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(input).toHaveValue("");
    await page.keyboard.press("Escape");
    await expect(input).toBeHidden();
    await expectFocusSomewhere(page);

    await page.keyboard.press("ControlOrMeta+k");
    await expect(input).toBeFocused();
    await page.keyboard.type("Insights");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/insights$/);
    await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
    await expect(input).toBeHidden();
    await expectFocusSomewhere(page);
  });

  await test.step("an Insights widget moves by keyboard", async () => {
    const handle = page.getByRole("button", { name: "Move Completion widget" });
    await tabTo(page, handle);
    await expectFocus(page, handle);
    await page.keyboard.press("Space");
    await expect(page.getByText(/Picked up Completion widget/)).toBeAttached();
    await afterLift(page);
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByText("Completion widget: position 1 of 6.")).toBeAttached();
    await page.keyboard.press("Space");
    await expect(page.getByText(/Moved Completion widget to position 1/)).toBeAttached();
    await expectFocus(page, handle);
  });

  await test.step("a task is deleted, and Undo brings it back", async () => {
    const boardLink = page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Board" });
    await tabTo(page, boardLink, { back: true });
    await page.keyboard.press("Enter");
    await expect(board(page)).toBeVisible();
    const target = cardTitle(page, TITLE);
    await tabTo(page, target, { max: 120 });
    await expectFocus(page, target);
    await page.keyboard.press("Enter");
    await expect(drawer).toBeVisible();
    const remove = drawer.getByRole("button", { name: "Delete task" });
    await tabTo(page, remove, { back: true, max: 10 });
    await page.keyboard.press("Enter");
    await expect(drawer).toBeHidden();
    await expect(board(page).getByRole("article", { name: TITLE })).toHaveCount(0);
    await expectFocusSomewhere(page);

    // Ctrl or Cmd+Z runs the toast's Undo from wherever the keyboard is, outside a text field.
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute(
      "aria-keyshortcuts",
      "Meta+Z Control+Z",
    );
    await page.keyboard.press("ControlOrMeta+z");
    await expect(board(page).getByRole("article", { name: TITLE })).toBeVisible();
    await expectFocus(page, cardTitle(page, TITLE));
  });

  await test.step("a new guest session starts, and continues as a new guest", async () => {
    const start = page.getByRole("button", { name: /Start a new guest session/ });
    await tabTo(page, start, { back: true, max: 150 });
    await expectFocus(page, start);
    await page.keyboard.press("Enter");
    const confirm = page.getByRole("alertdialog", { name: "Start a new guest session?" });
    await expect(confirm).toBeVisible();
    await expectFocus(page, confirm.getByRole("button", { name: "Cancel" }));
    await page.keyboard.press("Tab");
    await expectFocus(page, confirm.getByRole("button", { name: "Start new session" }));
    await page.keyboard.press("Enter");

    const signIn = page.getByRole("heading", { level: 1, name: "Sign in to Playbook" });
    await expect(signIn).toBeVisible();
    const proceed = page.getByRole("button", { name: "Continue as guest" });
    await tabTo(page, proceed, { max: 10 });
    await expectFocus(page, proceed);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Load sample board" })).toBeVisible();
    // The board's main area takes focus on arrival, so the new page is read; Tab goes on into it.
    await expect(page.locator("main#main")).toBeFocused();
    const load = page.getByRole("button", { name: "Load sample board" });
    await tabTo(page, load, { max: 10 });
    await expectFocus(page, load);
  });
});
