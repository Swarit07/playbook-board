import { withDeadline } from "../../../lib/withDeadline";
import { boardClient } from "../../board/data/client";
import { assertOk } from "../../board/data/errors";
import {
  afterJoinKey,
  byId,
  byKey,
  countFirst,
  PAGE_SIZE,
  readAll,
  type JoinKey,
} from "../../board/data/readAll";
import type { Member } from "../types";
import {
  FOREIGN_KEY_VIOLATION,
  LinkGoneError,
  RowMissingError,
  UNIQUE_VIOLATION,
  type JoinRow,
} from "./writeSupport";
import type { NewNamedRow, NamedRowPatch } from "./schemas";

const MEMBER_COLUMNS = "id, user_id, name, color, created_at";

/*
 * Reads load whole tables: Row Level Security decides which rows; the client never filters by
 * user. Each read goes in pages past the API's row cap, with the deadline and the query's signal
 * on each page. Writes never send `user_id`: the column defaults to auth.uid() and the policies
 * check it.
 */

/** Oldest first, and by id where two were made at the same moment. */
export const byCreation = <T extends { id: string; created_at: string }>(a: T, b: T) =>
  byKey(a.created_at, b.created_at) || byKey(a.id, b.id);

export async function fetchMembers(signal?: AbortSignal): Promise<Member[]> {
  const rows = await readAll<Member, string>(
    (after, first, pageSignal) => {
      const query = boardClient().from("team_members").select(MEMBER_COLUMNS, countFirst(first));
      return (after === null ? query : query.gt("id", after))
        .order("id")
        .limit(PAGE_SIZE)
        .abortSignal(pageSignal);
    },
    byId,
    signal,
  );
  return rows.sort(byCreation);
}

export async function fetchTaskAssignees(signal?: AbortSignal): Promise<JoinRow[]> {
  const rows = await readAll<{ task_id: string; member_id: string }, JoinKey>(
    (after, first, pageSignal) => {
      const query = boardClient()
        .from("task_assignees")
        .select("task_id, member_id", countFirst(first));
      return (after === null ? query : query.or(afterJoinKey(after, "member_id")))
        .order("task_id")
        .order("member_id")
        .limit(PAGE_SIZE)
        .abortSignal(pageSignal);
    },
    (row) => [row.task_id, row.member_id],
    signal,
  );
  return rows.map((row) => ({ taskId: row.task_id, refId: row.member_id }));
}

/**
 * Inserts a member with the id the browser chose. A duplicate id usually means an earlier attempt
 * was saved and only its answer was lost, so the id is read back: found means saved.
 */
export async function insertMember(row: NewNamedRow): Promise<void> {
  const members = () => boardClient().from("team_members");
  const response = await withDeadline((signal) =>
    members().insert(row).select("id").abortSignal(signal),
  );
  if (response.error?.code !== UNIQUE_VIOLATION) {
    assertOk(response);
    return;
  }
  const existing = await withDeadline((signal) =>
    members().select("id").eq("id", row.id).abortSignal(signal),
  );
  assertOk(existing);
  if ((existing.data ?? []).length === 0) throw new RowMissingError();
}

/** A member's name and color as saved now, for a Retry's check; null when the member is gone. */
export async function readMember(id: string): Promise<{ name: string; color: string } | null> {
  const response = await withDeadline((signal) =>
    boardClient().from("team_members").select("name, color").eq("id", id).abortSignal(signal),
  );
  assertOk(response);
  return response.data?.[0] ?? null;
}

/** Renames a member. No row back means the member is gone for this guest. */
export async function updateMember(id: string, patch: NamedRowPatch): Promise<void> {
  const response = await withDeadline((signal) =>
    boardClient().from("team_members").update(patch).eq("id", id).select("id").abortSignal(signal),
  );
  assertOk(response);
  if ((response.data ?? []).length === 0) throw new RowMissingError();
}

/**
 * Removes a member; the database removes its assignments by cascade. No row back means it was
 * already gone, which is the outcome a remove wants.
 */
export async function deleteMember(id: string): Promise<void> {
  const response = await withDeadline((signal) =>
    boardClient().from("team_members").delete().eq("id", id).select("id").abortSignal(signal),
  );
  assertOk(response);
}

export async function deleteTaskAssignees(taskId: string, memberIds: string[]): Promise<void> {
  const response = await withDeadline((signal) =>
    boardClient()
      .from("task_assignees")
      .delete()
      .eq("task_id", taskId)
      .in("member_id", memberIds)
      .abortSignal(signal),
  );
  assertOk(response);
}

/**
 * Adds assignments. A row already there is left alone (ON CONFLICT DO NOTHING), so a write that
 * committed but lost its answer can be sent again. A foreign key refusal means the task or a
 * member is gone; which one is read back.
 */
export async function upsertTaskAssignees(taskId: string, memberIds: string[]): Promise<void> {
  const response = await withDeadline((signal) =>
    boardClient()
      .from("task_assignees")
      .upsert(
        memberIds.map((memberId) => ({ task_id: taskId, member_id: memberId })),
        { onConflict: "task_id,member_id", ignoreDuplicates: true },
      )
      .abortSignal(signal),
  );
  if (response.error?.code === FOREIGN_KEY_VIOLATION)
    throw new LinkGoneError(await whichGone(taskId));
  assertOk(response);
}

/** After a foreign key refusal: the task if it no longer exists for this guest, else the ref. */
export async function whichGone(taskId: string): Promise<"task" | "ref"> {
  const response = await withDeadline((signal) =>
    boardClient().from("tasks").select("id").eq("id", taskId).abortSignal(signal),
  );
  assertOk(response);
  return (response.data ?? []).length === 0 ? "task" : "ref";
}
