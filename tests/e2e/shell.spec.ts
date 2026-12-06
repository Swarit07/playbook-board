import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

const navLink = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Main" }).getByRole("link", { name });

/** On phones the nav lives in a drawer opened from the top bar. */
async function openNav(page: Page) {
  if (isPhone(page)) await page.getByRole("button", { name: "Open navigation" }).click();
}

test("the nav moves between pages without a full reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Board" })).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.dataset.sameDocument = "yes";
  });

  await openNav(page);
  await navLink(page, "Insights").click();

  await expect(page).toHaveURL(/\/insights$/);
  await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-same-document", "yes");
  await expect(page.locator('nav[aria-label="Main"] a[href="/insights"]')).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("a deep link to Insights survives a refresh", async ({ page }) => {
  await page.goto("/insights");
  await page.reload();
  await expect(page).toHaveTitle("Insights · Playbook");
  await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
});

test("the sign-in page renders over the glyph field", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
});

test("an unknown path goes to the board", async ({ page }) => {
  await page.goto("/no-such-page");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Board" })).toBeVisible();
});

test("the glyph field is decorative and never takes the pointer", async ({ page }) => {
  await page.goto("/");
  const field = page.locator("canvas");
  await expect(field).toHaveCount(1);
  await expect(field.locator("xpath=..")).toHaveAttribute("aria-hidden", "true");
  await expect(field.locator("xpath=..")).toHaveCSS("pointer-events", "none");
});

test("the skip link is the first stop and moves focus to the page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Board" })).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();

  await page.keyboard.press("Enter");
  await expect(page.locator("main#main")).toBeFocused();
});

test("the nav works from the keyboard with a visible focus ring", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Board" })).toBeVisible();
  await page.keyboard.press("Tab"); // skip link

  if (isPhone(page)) {
    await page.keyboard.press("Tab");
    const menu = page.getByRole("button", { name: "Open navigation" });
    await expect(menu).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(navLink(page, "Board")).toBeFocused();
  } else {
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Collapse sidebar" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(navLink(page, "Board")).toBeFocused();
  }

  await page.keyboard.press("Tab");
  const insights = navLink(page, "Insights");
  await expect(insights).toBeFocused();
  await expect(insights).toHaveCSS("outline-style", "solid");
  await expect(insights).toHaveCSS("outline-width", "2px");

  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
  await expect(page.locator("main#main")).toBeFocused();
});

test("the sidebar collapses to icons on desktop and keeps its names", async ({ page }) => {
  test.skip(isPhone(page), "Phones use the drawer instead");
  await page.goto("/");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(navLink(page, "Insights")).toBeVisible();
  await expect(page.locator("#sidebar")).toHaveCSS("width", "56px");
});

test("the phone drawer closes with Escape and returns focus", async ({ page }) => {
  test.skip(!isPhone(page), "Only phones have the drawer");
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Open navigation" });
  await expect(page.locator("#sidebar")).not.toBeInViewport();
  await menu.click();
  await expect(navLink(page, "Board")).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#sidebar")).not.toBeInViewport();
});
