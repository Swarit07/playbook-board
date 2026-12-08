import { withDeadline } from "../../../lib/withDeadline";
import { boardClient } from "../../board/data/client";
import { assertOk } from "../../board/data/errors";
import { byId, countFirst, PAGE_SIZE, readAll } from "../../board/data/readAll";
import {
  FOREIGN_KEY_VIOLATION,
  LinkGoneError,
  RowMissingError,
  UNIQUE_VIOLATION,
} from "../../team/data/writeSupport";
import type { ActivityRow, Comment, Subtask } from "../types";
import type { Placed, PositionUpdate } from "./planMove";
import type { NewComment, NewSubtask, SubtaskPatch } from "./schemas";

const SUBTASK_COLUMNS = "id, task_id, user_id, title, is_done, position, created_at";
const COMMENT_COLUMNS = "id, task_id, user_id, body, created_at";
const ACTIVITY_COLUMNS = "id, task_id, user_id, kind, detail, created_at";

/*
 * Reads: Row Level Security decides which rows; the client never filters by user. Each read loads
 * every row through readAll, so nothing is cut at the API's row cap, and each page carries the
 * write deadline and the query's abort signal.
 */

/** Every subtask the guest can read, for the whole board. */
export function fetchSubtasks(signal?: AbortSignal): Promise<Subtask[]> {
  return readAll<Subtask, string>(
    (after, first, pageSignal) => {
      const query = boardClient().from("subtasks").select(SUBTASK_COLUMNS, countFirst(first));
      return (after === null ? query : query.gt("id", after))
        .order("id")
        .limit(PAGE_SIZE)
        .abortSignal(pageSignal);
    },
    byId,
    signal,
  );
}

/** One task's comments. */
export function fetchComments(taskId: string, signal?: AbortSignal): Promise<Comment[]> {
  return readAll<Comment, string>(
    (after, first, pageSignal) => {
      const query = boardClient()
        .from("comments")
        .select(COMMENT_COLUMNS, countFirst(first))
        .eq("task_id", taskId);
      return (after === null ? query : query.gt("id", after))
        .order("id")
        .limit(PAGE_SIZE)
        .abortSignal(pageSignal);
    },
    byId,
    signal,
  );
}

/** One task's history, written only by the database's triggers. */
export function fetchActivity(taskId: string, signal?: AbortSignal): Promise<ActivityRow[]> {
  return readAll<ActivityRow, ActivityRow["id"]>(
    (after, first, pageSignal) => {
      const query = boardClient()
        .from("task_activity")
        .select(ACTIVITY_COLUMNS, countFirst(first))
        .eq("task_id", taskId);
      return (after === null ? query : query.gt("id", after))
        .order("id")
        .limit(PAGE_SIZE)
        .abortSignal(pageSignal);
    },
    byId,
    signal,
  );
}

/*
 * Writes act on one row, named by its id and its task, and never send `user_id`: the column
 * defaults to auth.uid() and the policies check it. Each request carries the write deadline.
 */

interface Answer {
  status: number;
  error: { code?: string } | null;
  data: unknown[] | null;
}

/**
 * Inserts a row with the id the browser chose. The only foreign key a guest can break is the
 * task's, so a refusal means the task is gone. A duplicate id usually means an earlier attempt was
 * saved and only its answer was lost, so the id is read back: found means saved, and nothing is
 * added twice.
 */
async function insertOnce(
  insert: (signal: AbortSignal) => PromiseLike<Answer>,
  readBack: (signal: AbortSignal) => PromiseLike<Answer>,
) {
  const response = await withDeadline(insert);
  if (response.error?.code === FOREIGN_KEY_VIOLATION) throw new LinkGoneError("task");
  if (response.error?.code !== UNIQUE_VIOLATION) {
    assertOk(response);
    return;
  }
  const existing = await withDeadline(readBack);
  assertOk(existing);
  if ((existing.data ?? []).length === 0) throw new RowMissingError();
}

export const insertSubtask = (row: NewSubtask) =>
  insertOnce(
    (signal) => boardClient().from("subtasks").insert(row).select("id").abortSignal(signal),
    (signal) => boardClient().from("subtasks").select("id").eq("id", row.id).abortSignal(signal),
  );

export const insertComment = (row: NewComment) =>
  insertOnce(
    (signal) => boardClient().from("comments").insert(row).select("id").abortSignal(signal),
    (signal) => boardClient().from("comments").select("id").eq("id", row.id).abortSignal(signal),
  );

/**
 * One subtask's columns as saved now, for a Retry's check; null when it, or its task, is gone.
 * Only ids and column names go into the request.
 */
export async function readSubtask(
  taskId: string,
  id: string,
): Promise<Pick<Subtask, "title" | "is_done" | "position"> | null> {
  const response = await withDeadline((signal) =>
    boardClient()
      .from("subtasks")
      .select("title, is_done, position")
      .eq("id", id)
      .eq("task_id", taskId)
      .abortSignal(signal),
  );
  assertOk(response);
  return response.data?.[0] ?? null;
}

/**
 * Where each of one task's subtasks sits, as saved now, for a move Retry's check. Read in pages
 * like every list; only ids and column names go into the requests.
 */
export function readSubtaskPlaces(taskId: string): Promise<Placed[]> {
  return readAll<Placed, string>((after, first, pageSignal) => {
    const query = boardClient()
      .from("subtasks")
      .select("id, position, created_at", countFirst(first))
      .eq("task_id", taskId);
    return (after === null ? query : query.gt("id", after))
      .order("id")
      .limit(PAGE_SIZE)
      .abortSignal(pageSignal);
  }, byId);
}

/** Sets one column of one subtask. No row back means the subtask, or its task, is gone. */
export async function updateSubtask(taskId: string, id: string, patch: SubtaskPatch) {
  const response = await withDeadline((signal) =>
    boardClient()
      .from("subtasks")
      .update(patch)
      .eq("id", id)
      .eq("task_id", taskId)
      .select("id")
      .abortSignal(signal),
  );
  assertOk(response);
  if ((response.data ?? []).length === 0) throw new RowMissingError();
}

/** Removes one subtask. No row matched means it was already gone, which is what a remove wants. */
export async function deleteSubtask(taskId: string, id: string) {
  const response = await withDeadline((signal) =>
    boardClient().from("subtasks").delete().eq("id", id).eq("task_id", taskId).abortSignal(signal),
  );
  assertOk(response);
}

/**
 * Writes a move: one position update per row, sent together, the moved row first. Only the moved
 * row's id comes back, so a moved row that no longer exists is reported; a neighbour gone
 * meanwhile needs no position. If any request fails, the whole move counts as failed.
 */
export async function updateSubtaskPositions(taskId: string, updates: readonly PositionUpdate[]) {
  const [moved, ...neighbours] = updates;
  if (!moved) return;
  const place = ({ id, position }: PositionUpdate) =>
    boardClient().from("subtasks").update({ position }).eq("id", id).eq("task_id", taskId);
  const [movedResponse, ...neighbourResponses] = await Promise.all([
    withDeadline((signal) => place(moved).select("id").abortSignal(signal)),
    ...neighbours.map((update) => withDeadline((signal) => place(update).abortSignal(signal))),
  ]);
  assertOk(movedResponse);
  for (const response of neighbourResponses) assertOk(response);
  if ((movedResponse.data ?? []).length === 0) throw new RowMissingError();
}
