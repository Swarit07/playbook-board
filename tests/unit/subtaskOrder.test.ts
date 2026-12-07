import { describe, expect, it } from "vitest";
import { inOrder, moveId, positionAt } from "../../src/features/task/subtaskOrder";

const items = [
  { id: "c", position: 3000 },
  { id: "a", position: 1000 },
  { id: "b", position: 2000 },
];

describe("subtask order", () => {
  it("sorts by position without changing the input", () => {
    expect(inOrder(items).map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(items[0]?.id).toBe("c");
  });

  it("moves an id to an index", () => {
    expect(moveId(["a", "b", "c"], "a", 2)).toEqual(["b", "c", "a"]);
    expect(moveId(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
  });

  it("gives a position strictly between the new neighbors", () => {
    const sorted = inOrder(items);
    const down = positionAt(sorted, "a", 1); // between b and c
    expect(down).toBeGreaterThan(2000);
    expect(down).toBeLessThan(3000);
    const up = positionAt(sorted, "c", 1); // between a and b
    expect(up).toBeGreaterThan(1000);
    expect(up).toBeLessThan(2000);
  });

  it("goes past the ends", () => {
    const sorted = inOrder(items);
    expect(positionAt(sorted, "c", 0)).toBeLessThan(1000);
    expect(positionAt(sorted, "a", 2)).toBeGreaterThan(3000);
  });

  it("returns null when the item stays where it is or is unknown", () => {
    const sorted = inOrder(items);
    expect(positionAt(sorted, "b", 1)).toBeNull();
    expect(positionAt(sorted, "zzz", 0)).toBeNull();
  });
});
