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
    const current = page
      .getByRole("complementary", { name: "Sidebar" })
      .locator("a[aria-current=page]");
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
