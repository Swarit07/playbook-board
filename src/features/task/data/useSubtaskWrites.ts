import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { positionBetween } from "../../../lib/position";
import { queryKeys } from "../../../lib/queryKeys";
import { isPendingDelete } from "../../board/data/pendingDeletes";
import {
  LinkGoneError,
  RowMissingError,
  failureToast,
  holdLists,
  isLatest,
  nextAttempt,
} from "../../team/data/writeSupport";
import type { Subtask } from "../types";
import { deleteSubtask, insertSubtask, updateSubtask } from "./api";
import {
  newSubtaskSchema,
  subtaskTitleSchema,
  type NewSubtask,
  type SubtaskPatch,
} from "./schemas";
import { SUBTASK_COPY, settleSubtaskWrite, subtaskWriteKey } from "./support";

/*
 * The invariant: every subtask write is one statement on one row, named by the id of the row the
 * user acted on and its task, setting only the column the user changed. No write lists, replaces
 * or deletes by task, so a row this tab has not loaded, or another tab created, is never changed
 * or removed, and a column another tab changed is never written back. A write is refused unless
 * the row is in this tab's list under that task.
 */

const listKey = queryKeys.subtasks();

/** A subtask's field, counted per write so a failure knows when a later write has taken over. */
type Field = "exists" | "title" | "is_done" | "position";
const fieldKey = (id: string, field: Field) => `subtask:${id}:${field}`;

/** One field and its value: what an edit sets, and what its rollback restores. */
type Edit = { field: "title"; value: string } | { field: "is_done"; value: boolean };

interface AddRequest {
  /** The task, read by the save indicator. */
  id: string;
  row: NewSubtask;
  attempt: number;
}

interface EditRequest {
  id: string;
  subtaskId: string;
  edit: Edit;
  attempt: number;
  /** The field as the list showed it before this edit. */
  before: Edit | null;
}

interface RemoveRequest {
  id: string;
  subtaskId: string;
  attempt: number;
  /** The row as the list showed it before this remove. */
  removed: Subtask | null;
}

export interface SubtaskWrites {
  /** Adds a subtask at the end of the task's list. False if the title is invalid or refused. */
  add: (taskId: string, title: string) => boolean;
  toggle: (taskId: string, subtaskId: string, done: boolean) => void;
  /** False if the title is invalid or the subtask is not in this tab's list. */
  rename: (taskId: string, subtaskId: string, title: string) => boolean;
  remove: (taskId: string, subtaskId: string) => void;
}

const rowsOf = (client: QueryClient) => client.getQueryData<Subtask[]>(listKey);

const rowOf = (client: QueryClient, taskId: string, id: string) =>
  rowsOf(client)?.find((row) => row.id === id && row.task_id === taskId);

function put(client: QueryClient, row: Subtask) {
  client.setQueryData<Subtask[]>(listKey, (rows) =>
    rows && !rows.some((r) => r.id === row.id) ? [...rows, row] : rows,
  );
}

function drop(client: QueryClient, id: string) {
  client.setQueryData<Subtask[]>(listKey, (rows) => rows?.filter((row) => row.id !== id));
}

function setField(client: QueryClient, id: string, edit: Edit) {
  client.setQueryData<Subtask[]>(listKey, (rows) =>
    rows?.map((row) => (row.id === id ? { ...row, [edit.field]: edit.value } : row)),
  );
}

const valueOf = (row: Subtask, field: Edit["field"]): Edit =>
  field === "title" ? { field, value: row.title } : { field, value: row.is_done };

const patchOf = (edit: Edit): SubtaskPatch =>
  edit.field === "title" ? { title: edit.value } : { is_done: edit.value };

const addRequest = (id: string, row: NewSubtask): AddRequest => ({ id, row, attempt: 0 });

const editRequest = (id: string, subtaskId: string, edit: Edit): EditRequest => ({
  id,
  subtaskId,
  edit,
  attempt: 0,
  before: null,
});

const removeRequest = (id: string, subtaskId: string): RemoveRequest => ({
  id,
  subtaskId,
  attempt: 0,
  removed: null,
});

/**
 * Optimistic subtask writes. Each failure undoes only its own row's field, and only if no later
 * write has touched that field; its Retry sends the same one-row write again under the same
 * checks.
 */
export function useSubtaskWrites(): SubtaskWrites {
  const client = useQueryClient();

  /**
   * The row as this tab's list shows it under that task, or undefined: also while the list has
   * not loaded ("not loaded" never reads as "none") and for a task waiting to be deleted.
   */
  const shownRow = useCallback(
    (taskId: string, id: string) =>
      isPendingDelete(client, taskId) ? undefined : rowOf(client, taskId, id),
    [client],
  );

  const { mutate: mutateAdd } = useMutation({
    mutationKey: subtaskWriteKey,
    mutationFn: ({ row }: AddRequest) => insertSubtask(row),
    onMutate: async (request) => {
      request.attempt = nextAttempt(fieldKey(request.row.id, "exists"));
      await holdLists(client, [listKey]);
      put(client, {
        ...request.row,
        is_done: false,
        user_id: "",
        created_at: new Date().toISOString(),
      });
    },
    onError: (error, request) => {
      const { id: taskId, row, attempt } = request;
      const latest = () => isLatest(fieldKey(row.id, "exists"), attempt);
      if (error instanceof LinkGoneError) {
        void client.invalidateQueries({ queryKey: queryKeys.tasks() });
      }
      // A remove made since owns the row.
      if (!latest()) return;
      drop(client, row.id);
      if (isPendingDelete(client, taskId)) return;
      failureToast(SUBTASK_COPY.add, error, () => {
        // An add that timed out may have been saved: once the refetch lists it, nothing is left
        // to send. Otherwise the same row goes again; a duplicate reads back as saved.
        const listed = rowsOf(client)?.some((r) => r.id === row.id) ?? true;
        if (latest() && !listed && !isPendingDelete(client, taskId)) {
          mutateAdd(addRequest(taskId, row));
        }
      });
    },
    onSettled: (_data, _error, { id }) => {
      settleSubtaskWrite(client, id);
    },
  });

  const { mutate: mutateEdit } = useMutation({
    mutationKey: subtaskWriteKey,
    mutationFn: ({ id, subtaskId, edit }: EditRequest) =>
      updateSubtask(id, subtaskId, patchOf(edit)),
    onMutate: async (request) => {
      request.attempt = nextAttempt(fieldKey(request.subtaskId, request.edit.field));
      await holdLists(client, [listKey]);
      const row = rowOf(client, request.id, request.subtaskId);
      request.before = row ? valueOf(row, request.edit.field) : null;
      setField(client, request.subtaskId, request.edit);
    },
    onError: (error, request) => {
      const { id: taskId, subtaskId, edit, attempt, before } = request;
      if (error instanceof RowMissingError) {
        // Gone for this guest: drop it here too, and say so once.
        const wasShown = rowOf(client, taskId, subtaskId) !== undefined;
        drop(client, subtaskId);
        if (wasShown && !isPendingDelete(client, taskId)) {
          failureToast(SUBTASK_COPY.edit, error, () => undefined);
        }
        return;
      }
      const latest = () => isLatest(fieldKey(subtaskId, edit.field), attempt);
      if (!latest()) return;
      if (before) setField(client, subtaskId, before);
      if (isPendingDelete(client, taskId)) return;
      failureToast(SUBTASK_COPY.edit, error, () => {
        if (latest() && shownRow(taskId, subtaskId)) {
          mutateEdit(editRequest(taskId, subtaskId, edit));
        }
      });
    },
    onSettled: (_data, _error, { id }) => {
      settleSubtaskWrite(client, id);
    },
  });

  const { mutate: mutateRemove } = useMutation({
    mutationKey: subtaskWriteKey,
    mutationFn: ({ id, subtaskId }: RemoveRequest) => deleteSubtask(id, subtaskId),
    onMutate: async (request) => {
      request.attempt = nextAttempt(fieldKey(request.subtaskId, "exists"));
      await holdLists(client, [listKey]);
      request.removed = rowOf(client, request.id, request.subtaskId) ?? null;
      drop(client, request.subtaskId);
    },
    onError: (error, request) => {
      const { id: taskId, subtaskId, attempt, removed } = request;
      const latest = () => isLatest(fieldKey(subtaskId, "exists"), attempt);
      if (!latest()) return;
      if (removed) put(client, removed);
      if (isPendingDelete(client, taskId)) return;
      failureToast(SUBTASK_COPY.remove, error, () => {
        if (latest() && shownRow(taskId, subtaskId)) {
          mutateRemove(removeRequest(taskId, subtaskId));
        }
      });
    },
    onSettled: (_data, _error, { id }) => {
      settleSubtaskWrite(client, id);
    },
  });

  const add = useCallback(
    (taskId: string, title: string) => {
      const rows = rowsOf(client);
      if (!rows || isPendingDelete(client, taskId)) return false;
      const last = rows
        .filter((row) => row.task_id === taskId)
        .reduce<number | null>(
          (max, row) => (max === null ? row.position : Math.max(max, row.position)),
          null,
        );
      const parsed = newSubtaskSchema.safeParse({
        id: crypto.randomUUID(),
        task_id: taskId,
        title,
        position: positionBetween(last, null),
      });
      if (!parsed.success) return false;
      mutateAdd(addRequest(taskId, parsed.data));
      return true;
    },
    [client, mutateAdd],
  );

  const toggle = useCallback(
    (taskId: string, subtaskId: string, done: boolean) => {
      const row = shownRow(taskId, subtaskId);
      if (row && row.is_done !== done) {
        mutateEdit(editRequest(taskId, subtaskId, { field: "is_done", value: done }));
      }
    },
    [mutateEdit, shownRow],
  );

  const rename = useCallback(
    (taskId: string, subtaskId: string, raw: string) => {
      const title = subtaskTitleSchema.safeParse(raw);
      const row = shownRow(taskId, subtaskId);
      if (!title.success || !row) return false;
      if (row.title !== title.data) {
        mutateEdit(editRequest(taskId, subtaskId, { field: "title", value: title.data }));
      }
      return true;
    },
    [mutateEdit, shownRow],
  );

  const remove = useCallback(
    (taskId: string, subtaskId: string) => {
      if (shownRow(taskId, subtaskId)) mutateRemove(removeRequest(taskId, subtaskId));
    },
    [mutateRemove, shownRow],
  );

  return { add, toggle, rename, remove };
}
