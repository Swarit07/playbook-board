import { withDeadline } from "../../../lib/withDeadline";
import { boardClient } from "../../board/data/client";
import { assertOk } from "../../board/data/errors";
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
 * user. Writes never send `user_id`: the column defaults to auth.uid() and the policies check it.
 */

export async function fetchMembers(): Promise<Member[]> {
  const response = await boardClient()
    .from("team_members")
    .select(MEMBER_COLUMNS)
    .order("created_at");
  assertOk(response);
  return response.data ?? [];
}

export async function fetchTaskAssignees(): Promise<JoinRow[]> {
  const response = await boardClient().from("task_assignees").select("task_id, member_id");
  assertOk(response);
  return (response.data ?? []).map((row) => ({ taskId: row.task_id, refId: row.member_id }));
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

/** The members assigned to one task, as the server holds them now. */
export async function readTaskAssignees(taskId: string): Promise<string[]> {
  const response = await withDeadline((signal) =>
    boardClient()
      .from("task_assignees")
      .select("member_id")
      .eq("task_id", taskId)
      .abortSignal(signal),
  );
  assertOk(response);
  return (response.data ?? []).map((row) => row.member_id);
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
