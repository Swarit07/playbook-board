import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn(() => ({})) }));

const url = "https://example-ref.supabase.co";
const key = "sb_publishable_test_key";

vi.stubEnv("VITE_SUPABASE_URL", url);
vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", key);
const { readSupabaseConfig } = await import("../../src/lib/supabase");
const clientCalls = [...vi.mocked(createClient).mock.calls];
vi.unstubAllEnvs();

describe("the Supabase client", () => {
  it("never takes a session from the page URL, and sends every request through the guard", () => {
    expect(clientCalls).toEqual([
      [
        url,
        key,
        {
          auth: { detectSessionInUrl: false },
          global: { fetch: expect.any(Function) as unknown },
        },
      ],
    ]);
  });
});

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

  it.each([
    ["a secret key", "sb_secret_abc123"],
    [
      "a legacy JWT key",
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig",
    ],
    ["an unknown key", "publishable_abc123"],
  ])("rejects %s", (_label, badKey) => {
    expect(
      readSupabaseConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: badKey }),
    ).toEqual({
      ok: false,
      problems: [{ name: "VITE_SUPABASE_PUBLISHABLE_KEY", reason: "not_publishable" }],
    });
  });

  it.each(["http://localhost:54321", "http://127.0.0.1:54321", "http://[::1]:54321"])(
    "accepts http for the local host %s",
    (localUrl) => {
      expect(
        readSupabaseConfig({ VITE_SUPABASE_URL: localUrl, VITE_SUPABASE_PUBLISHABLE_KEY: key }),
      ).toEqual({ ok: true, url: localUrl, key });
    },
  );

  it.each([
    "http://example-ref.supabase.co",
    "http://localhost.example.com",
    "http://10.0.0.5:54321",
    "not a url",
    "ftp://example.com",
    "example-ref.supabase.co",
  ])("rejects %s", (bad) => {
    expect(
      readSupabaseConfig({ VITE_SUPABASE_URL: bad, VITE_SUPABASE_PUBLISHABLE_KEY: key }),
    ).toEqual({ ok: false, problems: [{ name: "VITE_SUPABASE_URL", reason: "invalid" }] });
  });
});
