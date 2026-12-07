import { describe, expect, it } from "vitest";
import { checkName } from "../../src/lib/names";

describe("checkName", () => {
  it("trims and accepts names within the limit", () => {
    expect(checkName("  Ada  ", 60)).toEqual({ ok: true, name: "Ada" });
    expect(checkName("x".repeat(60), 60).ok).toBe(true);
  });

  it("refuses an empty or too-long name with a message", () => {
    expect(checkName("   ", 60)).toEqual({ ok: false, error: "Enter a name." });
    expect(checkName("x".repeat(41), 40)).toEqual({
      ok: false,
      error: "Use 40 characters or fewer.",
    });
  });

  it("counts code points, as the database does, not UTF-16 units", () => {
    expect(checkName("😀".repeat(40), 40).ok).toBe(true);
    expect(checkName("😀".repeat(41), 40).ok).toBe(false);
  });
});
