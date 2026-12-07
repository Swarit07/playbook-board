import { describe, expect, it } from "vitest";
import {
  bundleProblems,
  checkPublishableKey,
  findBundledSecrets,
} from "../../scripts/publishable-key-guard";

const jwtShaped = ["eyJhbGciOiJIUzI1NiJ9", "eyJyb2xlIjoic2VydmljZV9yb2xlIn0", "fake"].join(".");
const secret = ["sb", "secret", "unit", "fake"].join("_");

describe("checkPublishableKey", () => {
  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["blank", "   "],
    ["a publishable key", "sb_publishable_e2e_fake"],
  ])("lets the build continue when the key is %s", (_, value) => {
    expect(checkPublishableKey(value)).toBeNull();
  });

  it.each([
    ["a secret key", secret],
    ["a JWT-shaped legacy key", jwtShaped],
    ["anything else", "not-a-key"],
  ])("refuses %s with one line that names the variable, not the value", (_, value) => {
    const message = checkPublishableKey(value);
    expect(message).toContain("VITE_SUPABASE_PUBLISHABLE_KEY");
    expect(message).not.toContain(value);
    expect(message).not.toContain("\n");
  });
});

describe("findBundledSecrets", () => {
  it("names every VITE_ variable holding a secret key, never the value", () => {
    const messages = findBundledSecrets({
      VITE_SUPABASE_URL: "https://ref.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_fake",
      VITE_OTHER_KEY: secret,
      VITE_PADDED: `  ${secret}`,
      NOT_BUNDLED: secret,
    });
    expect(messages).toHaveLength(2);
    expect(messages.join(" ")).toContain("VITE_OTHER_KEY");
    expect(messages.join(" ")).toContain("VITE_PADDED");
    expect(messages.join(" ")).not.toContain("NOT_BUNDLED");
    for (const message of messages) expect(message).not.toContain(secret);
  });

  it("finds nothing in a clean environment", () => {
    expect(
      findBundledSecrets({ VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e_fake" }),
    ).toEqual([]);
  });
});

describe("bundleProblems", () => {
  it("reports a bad publishable key and a secret elsewhere together", () => {
    const problems = bundleProblems({
      VITE_SUPABASE_PUBLISHABLE_KEY: secret,
      VITE_OTHER_KEY: secret,
    });
    expect(problems).toHaveLength(2);
    for (const problem of problems) expect(problem).not.toContain(secret);
  });

  it("is empty when the key is unset", () => {
    expect(bundleProblems({})).toEqual([]);
  });
});
