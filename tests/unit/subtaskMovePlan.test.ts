import { describe, expect, it } from "vitest";
import { planSubtaskMove } from "../../src/features/task/data/planMove";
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
