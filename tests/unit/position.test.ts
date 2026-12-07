import { describe, expect, it } from "vitest";
import {
  POSITION_STEP,
  needsRespace,
  positionBetween,
  respace,
  sortByPosition,
} from "../../src/lib/position";

describe("positionBetween", () => {
  it("puts the first card of an empty column at 1000", () => {
    expect(positionBetween(null, null)).toBe(1000);
  });

  it("puts a card at the top 1000 below the first card", () => {
    expect(positionBetween(null, 3000)).toBe(2000);
    expect(positionBetween(null, 500)).toBe(-500);
  });

  it("puts a card at the bottom 1000 above the last card", () => {
    expect(positionBetween(4000, null)).toBe(5000);
  });

  it("puts a card between two cards at their midpoint", () => {
    expect(positionBetween(1000, 2000)).toBe(1500);
    expect(positionBetween(-1, 1)).toBe(0);
  });
});

describe("needsRespace", () => {
  it("is false at either end of a column", () => {
    expect(needsRespace(null, null)).toBe(false);
    expect(needsRespace(null, 1)).toBe(false);
    expect(needsRespace(1, null)).toBe(false);
  });

  it("is true only when the gap is under 1e-6", () => {
    expect(needsRespace(1, 1 + 2e-6)).toBe(false);
    expect(needsRespace(1, 1 + 1.5e-6)).toBe(false);
    expect(needsRespace(1, 1 + 5e-7)).toBe(true);
    expect(needsRespace(1, 1)).toBe(true);
  });
});

describe("respace", () => {
  it("spaces a column 1000 apart, starting at 1000", () => {
    expect(respace(0)).toEqual([]);
    expect(respace(4)).toEqual([1000, 2000, 3000, 4000]);
    expect(POSITION_STEP).toBe(1000);
  });
});

describe("sortByPosition", () => {
  it("orders by position without changing the input", () => {
    const input = [{ position: 3 }, { position: 1 }, { position: 2 }];
    expect(sortByPosition(input).map((t) => t.position)).toEqual([1, 2, 3]);
    expect(input.map((t) => t.position)).toEqual([3, 1, 2]);
  });
});

describe("many inserts", () => {
  it("keeps a column strictly ordered under random inserts until a re-space is needed", () => {
    let seed = 42;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
      return seed / 2 ** 31;
    };

    let column: number[] = [positionBetween(null, null)];
    for (let i = 0; i < 10_000; i += 1) {
      const index = Math.floor(random() * (column.length + 1));
      const before = column[index - 1] ?? null;
      const after = column[index] ?? null;
      if (needsRespace(before, after)) {
        column = respace(column.length);
        i -= 1;
        continue;
      }
      const position = positionBetween(before, after);
      column.splice(index, 0, position);
      expect(before === null || before < position).toBe(true);
      expect(after === null || position < after).toBe(true);
    }

    for (let i = 1; i < column.length; i += 1) {
      expect(column[i - 1]).toBeLessThan(column[i] ?? -Infinity);
    }
    expect(column).toHaveLength(10_001);
  });

  it("needs a re-space after repeated inserts into the same gap", () => {
    let before = 1000;
    const after = 2000;
    let inserts = 0;
    while (!needsRespace(before, after)) {
      before = positionBetween(before, after);
      inserts += 1;
    }
    expect(inserts).toBeGreaterThan(20);
    expect(inserts).toBeLessThan(60);
  });
});
