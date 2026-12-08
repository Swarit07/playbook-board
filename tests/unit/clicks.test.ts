import { describe, expect, it } from "vitest";
import { isRepeatClick, landedFromElsewhere } from "../../src/components/clicks";

describe("isRepeatClick", () => {
  it("lets a single click and a key press through, and stops the second click of a double", () => {
    expect(isRepeatClick({ detail: 0 })).toBe(false);
    expect(isRepeatClick({ detail: 1 })).toBe(false);
    expect(isRepeatClick({ detail: 2 })).toBe(true);
  });
});

describe("landedFromElsewhere", () => {
  it("stops a later click whose earlier click went to something else", () => {
    const last = { current: 0 };
    expect(landedFromElsewhere({ detail: 2 }, last)).toBe(true);
  });

  it("lets a run of clicks on the same element through, and a key press", () => {
    const last = { current: 0 };
    expect(landedFromElsewhere({ detail: 1 }, last)).toBe(false);
    expect(landedFromElsewhere({ detail: 2 }, last)).toBe(false);
    expect(landedFromElsewhere({ detail: 3 }, last)).toBe(false);
    expect(landedFromElsewhere({ detail: 0 }, last)).toBe(false);
  });
});
