import { boardClient } from "./client";
import { TaskMissingError, assertOk } from "./errors";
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

/** Postgres's unique-violation code. */
const UNIQUE_VIOLATION = "23505";

/**
 * Inserts a task with the id the browser chose. `number` is required by the generated type but
 * the database trigger always replaces it, so the placeholder is sent. A duplicate id means an
 * earlier attempt was saved and only its answer was lost, so it counts as saved.
 */
export async function insertTask(task: NewTask): Promise<void> {
  const response = await boardClient()
    .from("tasks")
    .insert({ ...task, number: NO_NUMBER_YET })
    .select(TASK_COLUMNS)
    .single();
  if (response.error?.code === UNIQUE_VIOLATION) return;
  assertOk(response);
}

/**
 * Writes a move: one update per row, sent together, the moved card first. The moved card's update
 * returns its id, so a card that no longer exists for this guest is reported rather than counted
 * as saved. A re-spaced neighbour that matches no row changes nothing and is ignored. If any
 * request fails the whole move counts as failed; the caller rolls back and refetches.
 */
export async function updateTaskPositions(updates: readonly PositionUpdate[]): Promise<void> {
  const [moved, ...neighbours] = updates;
  if (!moved) return;
  const tasks = () => boardClient().from("tasks");
  const [movedResponse, ...neighbourResponses] = await Promise.all([
    tasks()
      .update({ status: moved.status, position: moved.position })
      .eq("id", moved.id)
      .select("id"),
    ...neighbours.map(({ id, position }) => tasks().update({ position }).eq("id", id)),
  ]);
  assertOk(movedResponse);
  for (const response of neighbourResponses) assertOk(response);
  if ((movedResponse.data ?? []).length === 0) throw new TaskMissingError();
}
