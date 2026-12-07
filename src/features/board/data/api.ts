import { boardClient } from "./client";
import { assertOk } from "./errors";
import type { PositionUpdate } from "./cache";
import { NO_NUMBER_YET, type Task, type TaskStatus } from "./types";

const TASK_COLUMNS =
  "id, user_id, number, title, description, status, priority, due_date, position, created_at, updated_at";

/** Every task the guest can read. Row Level Security decides which; the client never filters. */
export async function fetchTasks(): Promise<Task[]> {
  const response = await boardClient().from("tasks").select(TASK_COLUMNS).order("position");
  assertOk(response);
  return response.data ?? [];
}

export interface NewTask {
  id: string;
  title: string;
  status: TaskStatus;
  position: number;
}

/**
 * Inserts a task with the id the browser chose. `number` is required by the generated type but
 * the database trigger always replaces it, so the placeholder is sent.
 */
export async function insertTask(task: NewTask): Promise<void> {
  const response = await boardClient()
    .from("tasks")
    .insert({ ...task, number: NO_NUMBER_YET })
    .select(TASK_COLUMNS)
    .single();
  assertOk(response);
}

/**
 * Writes a move: one update per row, sent together, the moved card first. An update that matches
 * no row (a card deleted in another tab) changes nothing. If any request fails the whole move
 * counts as failed; the caller rolls back and refetches.
 */
export async function updateTaskPositions(updates: readonly PositionUpdate[]): Promise<void> {
  const responses = await Promise.all(
    updates.map(({ id, status, position }) =>
      boardClient()
        .from("tasks")
        .update(status ? { status, position } : { position })
        .eq("id", id),
    ),
  );
  for (const response of responses) assertOk(response);
}
