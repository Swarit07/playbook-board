import { boardClient } from "./client";
import { TaskMissingError, assertOk } from "./errors";
import type { PositionUpdate } from "./cache";
import { idListSchema, type SampleRows, type TaskPatch } from "./schemas";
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
 * How long a task write may wait for an answer. Writes are sent one after another, so a request
 * that never answers would hold every later write back while the board looks saved; past this it
 * is abandoned and reported like a lost connection, with Retry.
 */
export const WRITE_TIMEOUT_MS = 15_000;

/**
 * Sends one request with a signal that aborts it after {@link WRITE_TIMEOUT_MS}. postgrest-js
 * answers an aborted request with status 0 and no code, which reads as "offline". The timer is
 * cleared however the request ends.
 */
async function withDeadline<T>(send: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, WRITE_TIMEOUT_MS);
  try {
    return await send(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/** Postgres's unique-violation code. */
const UNIQUE_VIOLATION = "23505";

/**
 * Inserts a task with the id the browser chose. `number` is required by the generated type but
 * the database trigger always replaces it, so the placeholder is sent. A duplicate id usually
 * means an earlier attempt was saved and only its answer was lost, so the id is read back: if
 * this guest can see it, the task is saved; if not, the id belongs to a row this guest cannot
 * reach and the task is reported missing.
 */
export async function insertTask(task: NewTask): Promise<void> {
  const response = await withDeadline((signal) =>
    boardClient()
      .from("tasks")
      .insert({ ...task, number: NO_NUMBER_YET })
      .select(TASK_COLUMNS)
      .abortSignal(signal)
      .single(),
  );
  if (response.error?.code !== UNIQUE_VIOLATION) {
    assertOk(response);
    return;
  }
  const existing = await withDeadline((signal) =>
    boardClient().from("tasks").select("id").eq("id", task.id).abortSignal(signal),
  );
  assertOk(existing);
  if ((existing.data ?? []).length === 0) throw new TaskMissingError();
}

/**
 * Writes a move: one update per row, sent together, the moved card first. The moved card's update
 * returns its id, so a card that no longer exists for this guest is reported rather than counted
 * as saved. Each request has its own deadline. A re-spaced neighbour that matches no row changes nothing and is ignored. If any
 * request fails the whole move counts as failed; the caller rolls back and refetches.
 */
export async function updateTaskPositions(updates: readonly PositionUpdate[]): Promise<void> {
  const [moved, ...neighbours] = updates;
  if (!moved) return;
  const tasks = () => boardClient().from("tasks");
  const [movedResponse, ...neighbourResponses] = await Promise.all([
    withDeadline((signal) =>
      tasks()
        .update({ status: moved.status, position: moved.position })
        .eq("id", moved.id)
        .select("id")
        .abortSignal(signal),
    ),
    ...neighbours.map(({ id, position }) =>
      withDeadline((signal) => tasks().update({ position }).eq("id", id).abortSignal(signal)),
    ),
  ]);
  assertOk(movedResponse);
  for (const response of neighbourResponses) assertOk(response);
  if ((movedResponse.data ?? []).length === 0) throw new TaskMissingError();
}

/**
 * Writes the changed columns of one task. Its id comes back, so a task that no longer exists for
 * this guest is reported rather than counted as saved.
 */
export async function updateTask(id: string, patch: TaskPatch): Promise<void> {
  const response = await withDeadline((signal) =>
    boardClient().from("tasks").update(patch).eq("id", id).select("id").abortSignal(signal),
  );
  assertOk(response);
  if ((response.data ?? []).length === 0) throw new TaskMissingError();
}

/**
 * Deletes one task. No row back means it was already gone for this guest, which is the outcome
 * a delete wants, so it counts as done.
 */
export async function deleteTask(id: string): Promise<void> {
  const response = await withDeadline((signal) =>
    boardClient().from("tasks").delete().eq("id", id).select("id").abortSignal(signal),
  );
  assertOk(response);
}

/**
 * Inserts several tasks in one request and returns the guest they were saved for. As with one
 * task, a duplicate id means an earlier attempt was saved and only its answer was lost: the ids are
 * read back, and the rows count as saved only if this guest can see every one. The insert is all
 * or nothing, so a partial read-back means the ids belong to rows this guest cannot reach.
 */
export async function insertTasks(rows: SampleRows): Promise<string> {
  const response = await withDeadline((signal) =>
    boardClient()
      .from("tasks")
      .insert(rows.map((row) => ({ ...row, number: NO_NUMBER_YET })))
      .select("id, user_id")
      .abortSignal(signal),
  );
  if (response.error?.code !== UNIQUE_VIOLATION) {
    assertOk(response);
    return guestOf(response.data ?? []);
  }
  const ids = rows.map((row) => row.id);
  const existing = await withDeadline((signal) =>
    boardClient().from("tasks").select("id, user_id").in("id", ids).abortSignal(signal),
  );
  assertOk(existing);
  const found = existing.data ?? [];
  if (found.length !== ids.length) throw new TaskMissingError();
  return guestOf(found);
}

/**
 * Whether the guest has any task other than these, read from the server rather than this tab's
 * cache, so a board filled in another tab is seen. The given ids are left out: rows an earlier
 * unanswered attempt saved, and tasks waiting to be deleted. They must all be UUIDs, since they
 * are written into the filter.
 */
export async function hasOtherTasks(exceptIds: readonly string[]): Promise<boolean> {
  const ids = idListSchema.parse(exceptIds);
  const response = await withDeadline((signal) =>
    boardClient()
      .from("tasks")
      .select("id")
      .not("id", "in", `(${ids.join(",")})`)
      .limit(1)
      .abortSignal(signal),
  );
  assertOk(response);
  return (response.data ?? []).length > 0;
}

function guestOf(rows: readonly { user_id: string }[]): string {
  const [first] = rows;
  if (!first) throw new TaskMissingError();
  return first.user_id;
}
