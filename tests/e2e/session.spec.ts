import { STORAGE_KEY, expect, test } from "./fixtures.ts";
import type { Page } from "@playwright/test";

const boardHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Board" });

const storedUserId = (page: Page) =>
  page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as { user: { id: string } }).user.id : null;
  }, STORAGE_KEY);

test("a first visit signs in once as a guest and shows the board", async ({ page, auth }) => {
  await page.goto("/");
  await expect(boardHeading(page)).toBeVisible();
  expect(auth.signups).toBe(1);
  expect(await storedUserId(page)).not.toBeNull();
});

test("a reload keeps the stored guest without signing in again", async ({ page, auth }) => {
  await page.goto("/");
  await expect(boardHeading(page)).toBeVisible();
  const guest = await storedUserId(page);

  await page.reload();
  await expect(boardHeading(page)).toBeVisible();
  expect(auth.signups).toBe(1);
  expect(await storedUserId(page)).toBe(guest);
});

test("a refused sign-in shows the launch card and Retry recovers", async ({ page, auth }) => {
  auth.reply = "disabled";
  await page.goto("/");

  const card = page.getByRole("alert").filter({ hasText: "Playbook could not start" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Guest sign-in is turned off");
  await expect(card).not.toContainText("raw server message");
  await expect(page.getByRole("heading", { name: "Playbook could not start" })).toBeFocused();

  auth.reply = "session";
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(boardHeading(page)).toBeVisible();
  await expect(page.locator("main#main")).toBeFocused();
  expect(auth.signups).toBe(2);
});

test("a session in the URL fragment is ignored and the stored guest kept", async ({
  page,
  auth,
}) => {
  await page.goto("/");
  await expect(boardHeading(page)).toBeVisible();
  const guest = await storedUserId(page);

  const fragmentToken = ["fragment", "token", "from", "a", "crafted", "link"].join("-");
  const fragmentRefresh = ["fragment", "refresh", "token"].join("-");
  await page.goto(
    `/#access_token=${fragmentToken}&refresh_token=${fragmentRefresh}&expires_in=3600&token_type=bearer&type=magiclink`,
  );
  await page.reload();
  await expect(boardHeading(page)).toBeVisible();
  expect(await storedUserId(page)).toBe(guest);
  expect(auth.signups).toBe(1);

  const storage = await page.evaluate(() =>
    Array.from({ length: localStorage.length }, (_, index) => {
      const key = localStorage.key(index) ?? "";
      return `${key}=${localStorage.getItem(key) ?? ""}`;
    }).join("\n"),
  );
  expect(storage).not.toContain(fragmentToken);
  expect(storage).not.toContain(fragmentRefresh);
  const carrying = auth.requests.filter(
    (request) => request.includes(fragmentToken) || request.includes(fragmentRefresh),
  );
  expect(carrying, "requests carrying the fragment's tokens").toEqual([]);
});

test("the sign-in page does not start a guest session", async ({ page, auth }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Playbook" })).toBeVisible();
  expect(auth.signups).toBe(0);
});

test("the chrome stays in place while the session starts", async ({ page }) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/auth/v1/signup", async (route) => {
    await held;
    await route.fallback();
  });

  await page.goto("/");
  await expect(page.getByRole("status")).toHaveText("Starting your guest session");
  await expect(page.getByRole("alert")).toHaveCount(0);
  const header = page.locator("header");
  const before = await header.boundingBox();

  release();
  await expect(boardHeading(page)).toBeVisible();
  expect(await header.boundingBox()).toEqual(before);
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`the launch card is centered at ${String(viewport.width)}x${String(viewport.height)}, its title focused without a ring`, async ({
    page,
    auth,
  }) => {
    auth.reply = "disabled";
    await page.setViewportSize(viewport);
    await page.goto("/");

    const card = page.getByRole("alert").filter({ hasText: "Playbook could not start" });
    await expect(card).toBeVisible();
    const box = await card.boundingBox();
    if (!box) throw new Error("the card has no box");
    const above = box.y;
    const below = viewport.height - (box.y + box.height);
    expect(Math.abs(above - below)).toBeLessThanOrEqual(2);

    const title = page.getByRole("heading", { name: "Playbook could not start" });
    await expect(title).toBeFocused();
    await expect(title).toHaveCSS("outline-style", "none");

    await page.keyboard.press("Tab");
    const retry = page.getByRole("button", { name: "Retry" });
    await expect(retry).toBeFocused();
    await expect(retry).toHaveCSS("outline-style", "solid");
  });
}

test("a launch card taller than the viewport scrolls instead of clipping", async ({
  page,
  auth,
}) => {
  auth.reply = "disabled";
  await page.setViewportSize({ width: 390, height: 240 });
  await page.goto("/");

  const card = page.getByRole("alert").filter({ hasText: "Playbook could not start" });
  await expect(card).toBeVisible();
  const box = await card.boundingBox();
  if (!box) throw new Error("the card has no box");
  expect(box.y).toBeGreaterThanOrEqual(0);
  await page.getByRole("button", { name: "Retry" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "Retry" })).toBeInViewport();
});
