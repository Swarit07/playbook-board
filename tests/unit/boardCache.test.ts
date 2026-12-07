import { describe, expect, it } from "vitest";
import { applyPositionUpdates, planMove } from "../../src/features/board/data/cache";
import type { Task, TaskStatus } from "../../src/features/board/data/types";

function task(id: string, status: TaskStatus, position: number): Task {
  return {
    id,
    user_id: "guest",
    number: 1,
    title: id,
    description: null,
    status,
    priority: "normal",
    due_date: null,
    position,
    created_at: "2026-12-07T00:00:00Z",
    updated_at: "2026-12-07T00:00:00Z",
  };
}

describe("planMove", () => {
  it("writes one row when there is room", () => {
    const tasks = [task("a", "todo", 1000), task("b", "done", 1000), task("c", "done", 2000)];

    const plan = planMove(tasks, { id: "a", status: "done", position: 1500 });

    expect(plan).toEqual([{ id: "a", status: "done", position: 1500 }]);
  });

  it("re-spaces the target column when the gap is too small, moved card first", () => {
    const tasks = [
      task("a", "todo", 1000),
      task("b", "done", 1000),
      task("c", "done", 1000 + 4e-7),
      task("d", "done", 5000),
    ];

    const plan = planMove(tasks, { id: "a", status: "done", position: 1000 + 2e-7 });

    expect(plan).toEqual([
      { id: "a", status: "done", position: 2000 },
      { id: "c", position: 3000 },
      { id: "d", position: 4000 },
    ]);
  });

  it("re-spaces when the new position equals a neighbour's", () => {
    const tasks = [task("a", "todo", 1000), task("b", "done", 1000)];

    expect(planMove(tasks, { id: "a", status: "done", position: 1000 })).toEqual([
      { id: "a", status: "done", position: 2000 },
    ]);
  });

  it("writes one row for a card that is not in the cache", () => {
    expect(planMove([], { id: "x", status: "todo", position: 1 })).toEqual([
      { id: "x", status: "todo", position: 1 },
    ]);
  });
});

describe("applyPositionUpdates", () => {
  it("applies status and position to the matching rows only", () => {
    const tasks = [task("a", "todo", 1000), task("b", "done", 1000)];

    const next = applyPositionUpdates(tasks, [
      { id: "a", status: "done", position: 2000 },
      { id: "b", position: 1000 },
    ]);

    expect(next.map((t) => [t.id, t.status, t.position])).toEqual([
      ["a", "done", 2000],
      ["b", "done", 1000],
    ]);
    expect(tasks[0]?.status).toBe("todo");
  });
});
