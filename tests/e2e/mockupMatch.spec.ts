import type { Locator } from "@playwright/test";
import { DEMO_TASKS } from "./demoTasks.ts";
import { expect, test } from "./fixtures.ts";

/** A computed style of an element or one of its pseudo-elements. */
const styleOf = (locator: Locator, property: string) =>
  locator.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);

test.beforeEach(({ tasks }) => {
  tasks.seed(DEMO_TASKS);
});

test("text sets at the font's own line height unless a style says otherwise", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await styleOf(page.locator("body"), "line-height")).toBe("normal");
});

test.describe("on a wide screen", () => {
  test.beforeEach(() => {
    test.skip(test.info().project.name !== "desktop", "one layout is enough for token values");
  });

  test("floating glass, wells, tints and rules take the mockup's values", async ({
    page,
    tasks,
  }) => {
    const id = tasks.rows[0]?.id ?? "";
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // The page on screen in the sidebar.
    const current = page.getByRole("navigation", { name: "Main" }).locator("a[aria-current=page]");
    expect(await styleOf(current, "background-color")).toBe("rgba(145, 196, 255, 0.1)");
    // A summary well: its ring and the shade under its top edge.
    expect(await styleOf(page.locator("[data-kpi-well]").first(), "box-shadow")).toContain(
      "rgba(0, 0, 0, 0.4) 0px 1px 0px 0px inset",
    );

    // The command menu: floating shadow, highlighted result, its rules.
    await page.getByRole("button", { name: /Search tasks or run a command/ }).click();
    const menu = page.getByRole("dialog", { name: "Command menu" });
    await expect(menu).toBeVisible();
    expect(await styleOf(menu, "box-shadow")).toContain("rgba(0, 0, 0, 0.75) 0px 24px 60px -16px");
    expect(
      await styleOf(menu.locator("[role=option][aria-selected=true]"), "background-color"),
    ).toBe("rgba(145, 196, 255, 0.15)");
    expect(await styleOf(menu.getByText("esc to close").locator(".."), "border-top-color")).toBe(
      "rgba(255, 255, 255, 0.07)",
    );
    await page.keyboard.press("Escape");

    // The drawer: its denser glass, the property well and the add-subtask outline.
    await page.goto(`/?task=${id}`);
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    expect(await styleOf(drawer, "background-color")).toBe("rgba(20, 23, 27, 0.8)");
    expect(await styleOf(drawer, "box-shadow")).toContain(
      "rgba(0, 0, 0, 0.75) 0px 24px 60px -16px",
    );
    expect(
      await styleOf(drawer.getByText("Priority", { exact: true }).locator(".."), "box-shadow"),
    ).toContain("rgba(0, 0, 0, 0.4) 0px 1px 0px 0px inset");
    expect(
      await styleOf(
        drawer.getByPlaceholder("Add subtask, press Enter").locator(".."),
        "box-shadow",
      ),
    ).toContain("rgba(255, 255, 255, 0.08) 0px 0px 0px 1px inset");
  });

  test("Insights pills and its large number take the mockup's values", async ({ page }) => {
    await page.goto("/insights");
    const reset = page.getByRole("button", { name: "Reset layout" });
    await expect(reset).toBeVisible();
    expect(await styleOf(reset, "background-color")).toBe("rgba(255, 255, 255, 0.04)");
    expect(await styleOf(reset, "box-shadow")).toContain("rgba(0, 0, 0, 0.24) 0px 1px 1px 0px");
    expect(await styleOf(reset, "height")).toBe("34px");
    const handle = page.getByRole("button", { name: /^Move Completion/ });
    expect(await styleOf(handle, "box-shadow")).toContain("rgba(0, 0, 0, 0.24) 0px 1px 1px 0px");
    const percent = page.getByText(/^\d+%$/).first();
    expect(await styleOf(percent, "letter-spacing")).toBe("-2.8px");
  });
});

test.describe("the top bar and sidebar", () => {
  test("name the board, centre the search, and hold the page's actions", async ({ page }) => {
    test.skip(test.info().project.name !== "desktop", "the wide layout");
    await page.goto("/");
    const header = page.getByRole("banner");
    await expect(header.getByText("My board / Board")).toBeVisible();
    const search = header.getByRole("button", { name: "Search tasks or run a command ⌘K" });
    const box = await search.boundingBox();
    expect(box?.width).toBe(360);
    const bar = await header.boundingBox();
    if (!box || !bar) throw new Error("no box");
    // Centred in the bar, give or take the breadcrumb and the actions.
    expect(Math.abs(box.x + box.width / 2 - (bar.x + bar.width / 2))).toBeLessThan(80);
    await expect(header.getByRole("button", { name: "New task" })).toBeVisible();
    await search.click();
    await expect(page.getByRole("dialog", { name: "Command menu" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(search).toBeFocused();

    const sidebar = page.getByRole("complementary", { name: "Sidebar" });
    await sidebar.getByRole("button", { name: "Search" }).click();
    await expect(page.getByRole("dialog", { name: "Command menu" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sidebar.getByRole("heading", { name: "Boards" })).toBeVisible();
    const row = sidebar.getByRole("link", { name: "My board 6 open tasks" });
    await expect(row).toHaveAttribute("aria-current", "page");
    await page.goto("/insights");
    await expect(row).not.toHaveAttribute("aria-current");
    await expect(page.getByRole("banner").getByText("My board / Insights")).toBeVisible();
    await row.click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("the sample's Demo data chip sits in the top bar", async ({ page, tasks }) => {
    tasks.rows.length = 0;
    await page.goto("/");
    await page.getByRole("button", { name: "Load sample board" }).click();
    await expect(page.getByRole("banner").getByText("Demo data", { exact: true })).toBeVisible();
  });

  test("fits a 360 px phone with navigation, search and New task each a full tap", async ({
    page,
  }) => {
    test.skip(test.info().project.name !== "phone", "the phone layout");
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/");
    const header = page.getByRole("banner");
    await expect(header.getByRole("button", { name: "New task" })).toBeVisible();
    expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const name of ["Open navigation", /^Search tasks or run a command/, "New task"]) {
      const control = header.getByRole("button", { name });
      await expect(control).toBeInViewport({ ratio: 1 });
      const size = await control.boundingBox();
      expect(size?.width, String(name)).toBeGreaterThanOrEqual(44);
      expect(size?.height, String(name)).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe("the board pane", () => {
  test("has its heading, a key for the eye, and quick filters counted over the whole board", async ({
    page,
  }) => {
    await page.goto("/");
    const pane = page.getByRole("region", { name: "Board", exact: true });
    await expect(pane.getByRole("heading", { level: 2, name: "Board" })).toBeVisible();
    // The key repeats the column headers, so assistive technology skips it.
    await expect(pane.locator("[aria-hidden=true]").getByText("In Review")).toHaveCount(1);
    await expect(pane.getByRole("radio", { name: "All, 8 tasks" })).toBeVisible();
    await expect(pane.getByRole("radio", { name: "Urgent and high, 3 tasks" })).toBeVisible();

    // Typing in the title filter narrows the board, not the counts.
    await pane.getByLabel("Filter by title").fill("release");
    await expect(pane.getByRole("article")).toHaveCount(1);
    await expect(pane.getByRole("radio", { name: "All, 8 tasks" })).toBeVisible();
    await expect(pane.getByRole("radio", { name: "Urgent and high, 3 tasks" })).toBeVisible();
  });

  test("never pushes the page sideways", async ({ page }) => {
    for (const width of test.info().project.name === "phone" ? [360, 390] : [768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const pane = page.getByRole("region", { name: "Board", exact: true });
      await expect(pane.getByRole("group", { name: "Filters" })).toBeVisible();
      const fits = await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      );
      expect(fits, `at ${String(width)} px`).toBe(true);
      const filters = await pane.getByRole("group", { name: "Filters" }).boundingBox();
      const box = await pane.boundingBox();
      if (!filters || !box) throw new Error("no box");
      expect(filters.x + filters.width, `at ${String(width)} px`).toBeLessThanOrEqual(
        box.x + box.width,
      );
    }
  });
});

test.describe("the task drawer", () => {
  test("names the status in its header and keeps the menu in a Status row", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Draft release notes", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Draft release notes" });
    const header = dialog.locator("header");
    await expect(header).toContainText(/PB-\d+\s*· To Do/);
    // The menu already says the status, so the header's copy is for the eye only.
    await expect(header.locator("[aria-hidden=true]").getByText("· To Do")).toHaveCount(1);
    await expect(header.getByRole("button", { name: /^Status:/ })).toHaveCount(0);
    const key = header.getByText(/^PB-\d+$/);
    expect(await styleOf(key, "font-size")).toBe("12px");
    expect(await styleOf(key, "color")).toBe("rgb(167, 175, 186)");

    // The Status row comes first in the property block, straight after the title.
    const menu = dialog.getByRole("button", { name: "Status: To Do" });
    await dialog.getByRole("textbox", { name: "Title" }).focus();
    await page.keyboard.press("Tab");
    await expect(menu).toBeFocused();
    expect(await styleOf(menu, "height")).toBe("30px");

    await menu.click();
    await page.getByRole("menuitemradio", { name: "In Progress" }).click();
    await expect(header).toContainText(/PB-\d+\s*· In Progress/);
  });

  test("reserves the title's two lines and the description's four, and spaces subtasks", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Draft release notes", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Draft release notes" });
    const title = dialog.getByRole("textbox", { name: "Title" });
    expect((await title.boundingBox())?.height).toBeCloseTo(62, 0);
    const description = dialog.getByRole("textbox", { name: "Description" });
    expect((await description.boundingBox())?.height).toBeCloseTo(109, 0);
    expect(await styleOf(description, "color")).toBe("rgb(226, 230, 234)");
    expect(await styleOf(description, "background-color")).toBe("rgba(4, 5, 6, 0.5)");

    // Both still grow with their text.
    await description.fill("One\nTwo\nThree\nFour\nFive\nSix");
    expect((await description.boundingBox())?.height).toBeGreaterThan(120);

    await dialog.getByRole("textbox", { name: "New subtask" }).fill("Check the copy");
    await page.keyboard.press("Enter");
    const row = dialog
      .getByRole("region", { name: "Subtasks" })
      .getByRole("listitem")
      .filter({ hasText: "Check the copy" });
    await expect(row).toBeVisible();
    expect(await styleOf(row, "column-gap")).toBe("10px");
  });
});

test.describe("Insights", () => {
  test("names the board over its title, and says when the tasks are samples", async ({
    page,
    tasks,
  }) => {
    await page.goto("/insights");
    const eyebrow = page.getByRole("main").getByText(/^My board/);
    await expect(eyebrow).toHaveText("My board");
    expect(await styleOf(eyebrow, "font-size")).toBe("13px");

    tasks.rows.length = 0;
    await page.goto("/");
    await page.getByRole("button", { name: "Load sample board" }).click();
    await expect(page.getByRole("banner").getByText("Demo data", { exact: true })).toBeVisible();
    // A phone keeps the navigation in a drawer.
    const opener = page.getByRole("button", { name: "Open navigation" });
    if (await opener.isVisible()) await opener.click();
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Insights" })
      .click();
    await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
    await expect(page.getByRole("main").getByText(/^My board/)).toHaveText("My board · demo data");
  });
});

test.describe("Sign in", () => {
  test.beforeEach(() => {
    test.skip(test.info().project.name !== "desktop", "one layout is enough for token values");
  });

  test("the card, heading, button and header take the mockup's values", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/sign-in");
    const card = page.getByRole("region", { name: "Sign in to Playbook" });
    await expect(card).toBeVisible();
    expect(await styleOf(card, "border-radius")).toBe("22px");
    expect(await styleOf(card, "padding")).toBe("26px 24px 22px");
    expect(await styleOf(card, "background-color")).toBe("rgba(20, 23, 27, 0.6)");
    expect(await styleOf(card, "box-shadow")).toContain("rgba(0, 0, 0, 0.9) 0px 40px 90px -30px");

    const heading = card.getByRole("heading", { level: 1 });
    expect(await styleOf(heading, "font-size")).toBe("26px");
    expect(await styleOf(heading, "line-height")).toBe("31.2px");
    expect(await styleOf(heading, "letter-spacing")).toBe("-0.52px");
    const button = card.getByRole("button", { name: "Continue as guest" });
    expect(await styleOf(button, "border-radius")).toBe("10px");

    const header = page.getByRole("banner");
    expect((await header.boundingBox())?.width).toBe(1200);
    expect(await styleOf(header.getByText("Demo", { exact: true }), "border-radius")).toBe("6px");
  });
});
