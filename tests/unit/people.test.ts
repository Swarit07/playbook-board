import { describe, expect, it } from "vitest";
import { initials, splitOverflow } from "../../src/lib/people";

describe("initials", () => {
  it.each([
    ["Avery", "A"],
    ["avery quinn", "AQ"],
    ["  Avery   Quinn  ", "AQ"],
    ["Avery Jo Quinn", "AQ"],
    ["Élodie Brun", "ÉB"],
    ["Мария Иванова", "МИ"],
    ["李 小龙", "李小"],
    ["😀 Robot", "😀R"],
    ["👩‍💻", "👩‍💻"],
    ["", "?"],
    ["   ", "?"],
  ])("%j → %j", (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});

describe("splitOverflow", () => {
  const items = ["a", "b", "c", "d", "e"];

  it("shows up to the limit and counts the rest", () => {
    expect(splitOverflow(items, 3)).toEqual({ shown: ["a", "b", "c"], hidden: ["d", "e"] });
    expect(splitOverflow(items, 2).hidden).toHaveLength(3);
  });

  it("hides nothing at or under the limit", () => {
    expect(splitOverflow(["a", "b"], 2)).toEqual({ shown: ["a", "b"], hidden: [] });
    expect(splitOverflow([], 3)).toEqual({ shown: [], hidden: [] });
  });
});
