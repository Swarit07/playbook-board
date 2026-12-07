import { describe, expect, it } from "vitest";
import { placeOf, planSubtaskMove, positionAtPlace } from "../../src/features/task/data/planMove";
import type { Subtask } from "../../src/features/task/types";

const row = (id: string, position: number): Subtask => ({
  id,
  task_id: "task",
  user_id: "guest",
  title: id,
  is_done: false,
  position,
  created_at: "2026-12-01T00:00:00Z",
});

const rows = [row("a", 1000), row("b", 2000), row("c", 3000)];

describe("planSubtaskMove", () => {
  it("writes only the moved row while a midpoint is left", () => {
    expect(planSubtaskMove(rows, "c", 1500)).toEqual([{ id: "c", position: 1500 }]);
    expect(planSubtaskMove(rows, "a", 4000)).toEqual([{ id: "a", position: 4000 }]);
    expect(planSubtaskMove(rows, "c", 0)).toEqual([{ id: "c", position: 0 }]);
  });

  it("re-spaces a crowded list 1000 apart, the moved row first, skipping rows already in place", () => {
    const crowded = [row("a", 1000), row("b", 1000 + 1e-7), row("c", 3000)];
    expect(planSubtaskMove(crowded, "c", 1000 + 5e-8)).toEqual([
      { id: "c", position: 2000 },
      { id: "b", position: 3000 },
    ]);
  });

  it("re-spaces when the new position equals its neighbour's", () => {
    const tied = [row("a", 1000), row("b", 1000), row("c", 3000)];
    expect(planSubtaskMove(tied, "c", 1000)).toEqual([
      { id: "c", position: 3000 },
      { id: "b", position: 2000 },
    ]);
  });

  it("writes only the moved row when it is not in the list", () => {
    expect(planSubtaskMove(rows, "x", 1000)).toEqual([{ id: "x", position: 1000 }]);
  });
});

describe("placeOf and positionAtPlace", () => {
  it("put a row back between the same neighbours, whatever their numbers are now", () => {
    const place = placeOf([row("a", 1000), row("c", 1500), row("b", 2000)], "c");
    expect(place).toEqual({ before: "a", after: "b", index: 1 });
    const now = [row("a", 5000), row("b", 6000), row("c", 7000)];
    expect(positionAtPlace(now, "c", place)).toBe(5500);
  });

  it("fall back to the same index when a neighbour is gone or out of order", () => {
    const place = { before: "a", after: "b", index: 1 };
    expect(positionAtPlace([row("a", 5000), row("c", 1)], "c", place)).toBe(6000);
    expect(positionAtPlace([row("b", 1000), row("a", 2000), row("c", 9)], "c", place)).toBe(1500);
  });

  it("keep an end of the list as an end", () => {
    const first = placeOf([row("c", 10), row("a", 1000)], "c");
    expect(first).toEqual({ before: null, after: "a", index: 0 });
    expect(positionAtPlace([row("a", 4000), row("b", 5000), row("c", 1)], "c", first)).toBe(3000);
  });
});
