import { describe, expect, it, vi } from "vitest";

vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn(() => ({})) }));

const { readSupabaseConfig } = await import("../../src/lib/supabase");

const url = "https://example-ref.supabase.co";
const key = "sb_publishable_test_key";

describe("readSupabaseConfig", () => {
  it("accepts both variables", () => {
    expect(
      readSupabaseConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key }),
    ).toEqual({ ok: true, url, key });
  });

  it("trims surrounding whitespace", () => {
    expect(
      readSupabaseConfig({
        VITE_SUPABASE_URL: ` ${url}\n`,
        VITE_SUPABASE_PUBLISHABLE_KEY: ` ${key} `,
      }),
    ).toEqual({ ok: true, url, key });
  });

  it("reports a missing URL", () => {
    expect(readSupabaseConfig({ VITE_SUPABASE_PUBLISHABLE_KEY: key })).toEqual({
      ok: false,
      problems: [{ name: "VITE_SUPABASE_URL", reason: "missing" }],
    });
  });

  it("reports a missing publishable key", () => {
    expect(readSupabaseConfig({ VITE_SUPABASE_URL: url })).toEqual({
      ok: false,
      problems: [{ name: "VITE_SUPABASE_PUBLISHABLE_KEY", reason: "missing" }],
    });
  });

  it("reports both when both are missing or blank", () => {
    expect(
      readSupabaseConfig({ VITE_SUPABASE_URL: "  ", VITE_SUPABASE_PUBLISHABLE_KEY: "" }),
    ).toEqual({
      ok: false,
      problems: [
        { name: "VITE_SUPABASE_URL", reason: "missing" },
        { name: "VITE_SUPABASE_PUBLISHABLE_KEY", reason: "missing" },
      ],
    });
  });

  it("reports a URL that is not http or https", () => {
    for (const bad of ["not a url", "ftp://example.com", "example-ref.supabase.co"]) {
      expect(
        readSupabaseConfig({ VITE_SUPABASE_URL: bad, VITE_SUPABASE_PUBLISHABLE_KEY: key }),
      ).toEqual({ ok: false, problems: [{ name: "VITE_SUPABASE_URL", reason: "invalid" }] });
    }
  });
});
