import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { databaseOrigin } from "../../vite.config.ts";
import { expect, test } from "./fixtures.ts";

test.describe("what the first visit's document asks for", () => {
  test("robots.txt is served as a file that allows every crawler", async ({ request }) => {
    const response = await request.get("/robots.txt");
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toMatch(/^text\/plain/);
    expect(await response.text()).toBe("User-agent: *\nAllow: /\n");
  });

  test("the page describes the app", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      /^Playbook is a Kanban task board/,
    );
  });

  test("opens a connection to the database's origin, and only that", async ({ page }) => {
    await page.goto("/");
    const hints = page.locator('link[rel="preconnect"]');
    await expect(hints).toHaveCount(1);
    await expect(hints).toHaveAttribute("href", "https://playbook-e2e.test");
    await expect(hints).toHaveAttribute("crossorigin", "");
  });

  test("fetches the board's chunk and CSS with the entry, and no other page's", async ({
    page,
  }) => {
    const scripts: string[] = [];
    page.on("request", (request) => {
      if (request.resourceType() === "script") scripts.push(new URL(request.url()).pathname);
    });
    await page.goto("/");
    const preloaded = await page
      .locator('link[rel="modulepreload"]')
      .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
    expect(preloaded.filter((href) => /\/BoardPage-[\w-]+\.js$/.test(href))).toHaveLength(1);
    expect(preloaded.join(" ")).not.toMatch(/InsightsPage|SignInPage/);
    const styles = page.locator('link[rel="preload"][as="style"]');
    expect(await styles.count()).toBeGreaterThan(0);

    await expect(page.getByRole("heading", { level: 1, name: "Board" })).toBeVisible();
    const board = scripts.filter((path) => /\/BoardPage-[\w-]+\.js$/.test(path));
    expect(board).toHaveLength(1);
  });

  test("names the blank before the first page loads, so the router has nothing to warn about", async ({
    page,
  }) => {
    const warnings: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "warning" || message.type() === "error") warnings.push(message.text());
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Board" })).toBeVisible();
    expect(warnings.filter((text) => text.includes("HydrateFallback"))).toEqual([]);
  });
});

test.describe("the build's connection hint", () => {
  test("takes only the origin of a URL the app accepts", () => {
    expect(databaseOrigin("https://example.supabase.co/")).toBe("https://example.supabase.co");
    expect(databaseOrigin(" https://db.example.test/rest/v1 ")).toBe("https://db.example.test");
    expect(databaseOrigin("http://127.0.0.1:54321")).toBe("http://127.0.0.1:54321");
    expect(databaseOrigin("http://db.example.test")).toBeNull();
    expect(databaseOrigin("not a url")).toBeNull();
    expect(databaseOrigin("")).toBeNull();
    expect(databaseOrigin(undefined)).toBeNull();
  });

  test("a build without the database URL has no hint and no unreplaced placeholder", async ({
    isMobile,
    hasTouch,
  }) => {
    test.skip(isMobile || hasTouch, "One build is enough; it has no screen size.");
    test.setTimeout(60_000);
    const outDir = await mkdtemp(join(tmpdir(), "playbook-unset-"));
    const saved = process.env.VITE_SUPABASE_URL;
    // Set but empty wins over any .env file, as the deploy without the variable would see it.
    process.env.VITE_SUPABASE_URL = "";
    try {
      await build({ logLevel: "silent", build: { outDir, emptyOutDir: true } });
      const html = await readFile(join(outDir, "index.html"), "utf8");
      expect(html).not.toContain('rel="preconnect"');
      expect(html).not.toContain("%VITE_");
      expect(html).toMatch(/rel="modulepreload" crossorigin href="\/assets\/BoardPage-/);
    } finally {
      if (saved === undefined) delete process.env.VITE_SUPABASE_URL;
      else process.env.VITE_SUPABASE_URL = saved;
      await rm(outDir, { recursive: true, force: true });
    }
  });
});
