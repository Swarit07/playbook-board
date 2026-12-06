import { afterEach, describe, expect, it, vi } from "vitest";

const key = "sb_publishable_test_key";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("loading the Supabase module with the real client", () => {
  it.each([
    ["https:ref.supabase.co", "https://ref.supabase.co"],
    ["https:/ref.supabase.co", "https://ref.supabase.co"],
    ["https:\\\\ref.supabase.co", "https://ref.supabase.co"],
    ["http:localhost:54321", "http://localhost:54321"],
    ["https://user:pass@ref.supabase.co/rest/v1/", "https://ref.supabase.co"],
  ])("does not throw for %s and uses the origin %s", async (url, origin) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("no network in unit tests"))),
    );
    vi.stubEnv("VITE_SUPABASE_URL", url);
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", key);

    const module = await import("../../src/lib/supabase");

    expect(module.supabase.ok).toBe(true);
    expect(
      module.readSupabaseConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key }),
    ).toEqual({ ok: true, url: origin, key });
  });
});
