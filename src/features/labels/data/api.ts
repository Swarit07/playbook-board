import { withDeadline } from "../../../lib/withDeadline";
import { boardClient } from "../../board/data/client";
import { assertOk } from "../../board/data/errors";
import { whichGone } from "../../team/data/api";
import type { NamedRowPatch, NewNamedRow } from "../../team/data/schemas";
import {
  FOREIGN_KEY_VIOLATION,
  LinkGoneError,
  NameTakenError,
  RowMissingError,
  UNIQUE_VIOLATION,
  type JoinRow,
} from "../../team/data/writeSupport";
import type { Label } from "../types";

const LABEL_COLUMNS = "id, user_id, name, color, created_at";

/*
 * As for members: whole tables, no user filter, and `user_id` never sent. Labels also have a
 * unique name per guest, ignoring case (labels_user_name_idx).
 */

export async function fetchLabels(): Promise<Label[]> {
  const response = await boardClient().from("labels").select(LABEL_COLUMNS).order("created_at");
  assertOk(response);
  return response.data ?? [];
}

export async function fetchTaskLabels(): Promise<JoinRow[]> {
  const response = await boardClient().from("task_labels").select("task_id, label_id");
  assertOk(response);
  return (response.data ?? []).map((row) => ({ taskId: row.task_id, refId: row.label_id }));
}

/**
 * Inserts a label with the id the browser chose. A unique violation is either this id, saved by
 * an earlier attempt whose answer was lost, or the name, taken since the check before sending.
 * Reading the id back tells them apart.
 */
export async function insertLabel(row: NewNamedRow): Promise<void> {
  const labels = () => boardClient().from("labels");
  const response = await withDeadline((signal) =>
    labels().insert(row).select("id").abortSignal(signal),
  );
  if (response.error?.code !== UNIQUE_VIOLATION) {
    assertOk(response);
    return;
  }
  const existing = await withDeadline((signal) =>
    labels().select("id").eq("id", row.id).abortSignal(signal),
  );
  assertOk(existing);
  if ((existing.data ?? []).length === 0) throw new NameTakenError();
}

/** Renames or recolors a label. A unique violation is a taken name; no row back, a gone label. */
export async function updateLabel(id: string, patch: NamedRowPatch): Promise<void> {
  const response = await withDeadline((signal) =>
    boardClient().from("labels").update(patch).eq("id", id).select("id").abortSignal(signal),
  );
  if (response.error?.code === UNIQUE_VIOLATION) throw new NameTakenError();
  assertOk(response);
  if ((response.data ?? []).length === 0) throw new RowMissingError();
}

/** Deletes a label; the database removes it from tasks by cascade. Already gone counts as done. */
export async function deleteLabel(id: string): Promise<void> {
  const response = await withDeadline((signal) =>
    boardClient().from("labels").delete().eq("id", id).select("id").abortSignal(signal),
  );
  assertOk(response);
}

export async function readTaskLabels(taskId: string): Promise<string[]> {
  const response = await withDeadline((signal) =>
    boardClient().from("task_labels").select("label_id").eq("task_id", taskId).abortSignal(signal),
  );
  assertOk(response);
  return (response.data ?? []).map((row) => row.label_id);
}

export async function deleteTaskLabels(taskId: string, labelIds: string[]): Promise<void> {
  const response = await withDeadline((signal) =>
    boardClient()
      .from("task_labels")
      .delete()
      .eq("task_id", taskId)
      .in("label_id", labelIds)
      .abortSignal(signal),
  );
  assertOk(response);
}

/** Adds labels to a task; rows already there are left alone (ON CONFLICT DO NOTHING). */
export async function upsertTaskLabels(taskId: string, labelIds: string[]): Promise<void> {
  const response = await withDeadline((signal) =>
    boardClient()
      .from("task_labels")
      .upsert(
        labelIds.map((labelId) => ({ task_id: taskId, label_id: labelId })),
        { onConflict: "task_id,label_id", ignoreDuplicates: true },
      )
      .abortSignal(signal),
  );
  if (response.error?.code === FOREIGN_KEY_VIOLATION)
    throw new LinkGoneError(await whichGone(taskId));
  assertOk(response);
}
