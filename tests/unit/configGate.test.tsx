import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubCanvas, stubGlyphTokens, stubReducedMotion } from "./helpers/canvas";
import { loadPages } from "./helpers/pages";

const URL_VALUE = "https://config-check.example.co";
const KEY_VALUE = "sb_publishable_config_value_do_not_render";

beforeEach(() => {
  stubCanvas();
  stubGlyphTokens();
  stubReducedMotion(true);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("no network in unit tests"))),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function renderAppAt(path: string) {
  const { routes } = await import("../../src/app/routes");
  // Each test imports the app afresh (resetModules), so its pages load again here.
  await loadPages(routes);
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />);
}

describe("the app without configuration", () => {
  it.each([
    ["VITE_SUPABASE_URL", "", KEY_VALUE],
    ["VITE_SUPABASE_PUBLISHABLE_KEY", URL_VALUE, ""],
  ])("names %s as missing on every route, sign-in included", async (name, url, key) => {
    vi.stubEnv("VITE_SUPABASE_URL", url);
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", key);

    for (const path of ["/", "/insights", "/sign-in"]) {
      await renderAppAt(path);
      const card = await screen.findByRole("alert");
      expect(card).toHaveTextContent("Playbook is not configured");
      expect(card).toHaveTextContent(`${name} is missing.`);
      expect(card).toHaveTextContent(".env.example");
      expect(card).toHaveTextContent(".env.local");
      expect(document.body).not.toHaveTextContent(KEY_VALUE);
      expect(document.body).not.toHaveTextContent(URL_VALUE);
      expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeInTheDocument();
      expect(
        screen.queryByRole("heading", { level: 1, name: /Board|Insights|Sign in/ }),
      ).toBeNull();
      document.body.replaceChildren();
    }
  });

  it("names both variables when neither is set", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "");
    await renderAppAt("/");
    const card = await screen.findByRole("alert");
    expect(card).toHaveTextContent("VITE_SUPABASE_URL is missing.");
    expect(card).toHaveTextContent("VITE_SUPABASE_PUBLISHABLE_KEY is missing.");
  });
});
