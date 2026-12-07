import type { Task } from "../../../src/features/board/components/statuses";

let nextId = 0;

/** A saved task with sensible defaults; override what the test cares about. */
export function makeTask(overrides: Partial<Task> = {}): Task {
  nextId += 1;
  return {
    id: `t${String(nextId)}`,
    number: nextId,
    title: `Task ${String(nextId)}`,
    status: "todo",
    priority: "normal",
    position: nextId * 1000,
    description: null,
    due_date: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    user_id: "guest-1",
    ...overrides,
  };
}
