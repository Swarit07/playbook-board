import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { positionBetween } from "../../../lib/position";
import { queryKeys } from "../../../lib/queryKeys";
import { isPendingDelete } from "../../board/data/pendingDeletes";
import {
  LinkGoneError,
  RowMissingError,
  holdLists,
  isFinal,
  isLatest,
  nextAttempt,
  releaseLists,
  reportFailure,
} from "../../team/data/writeSupport";
import {
  CHANGED_ELSEWHERE,
  editChains,
  retryAfterCheck,
  type ChainedEdit,
} from "../../board/data/retryCheck";
import { reportSaveFailure, saveFailures } from "../../board/data/saveFailures";
import type { Subtask } from "../types";
import {
  deleteSubtask,
  insertSubtask,
  readSubtask,
  readSubtaskPlaces,
  updateSubtask,
  updateSubtaskPositions,
} from "./api";
import {
  orderOf,
  placeOf,
  planSubtaskMove,
  positionAtPlace,
  savedPlace,
  type Place,
  type Placed,
  type PositionUpdate,
  type Spot,
} from "./planMove";
import {
  newSubtaskSchema,
  positionSchema,
  refusalOf,
  subtaskTitleSchema,
  type TextWriteResult,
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
 *
 * The single exception is a move's re-space: when no position is left between the moved row's new
 * neighbours, it also sets `position`, and only `position`, on that task's other subtasks in this
 * tab's list. It never sets a title or a check mark, never touches another task's subtasks, and
 * never a row this tab has not loaded.
 */

const listKey = queryKeys.subtasks();

/** This tab's unsettled edits of each subtask field, and moves of each row (see retryCheck.ts). */
const fieldChains = editChains();
const moveChains = editChains<Spot>();

/** Each client's moves not yet settled: the rows they place show this tab's numbers, not saved ones. */
const openMoves = new WeakMap<QueryClient, Set<MoveRequest>>();

function movesOf(client: QueryClient): Set<MoveRequest> {
  const moves = openMoves.get(client) ?? new Set<MoveRequest>();
  openMoves.set(client, moves);
  return moves;
}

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
  /** Its place in this tab's chain of unsettled edits of the field, for a Retry's check. */
  chain: ChainedEdit | null;
}

interface RemoveRequest {
  id: string;
  subtaskId: string;
  attempt: number;
  /** The row as the list showed it before this remove. */
  removed: Subtask | null;
}

interface MoveRequest {
  id: string;
  subtaskId: string;
  position: number;
  /** Planned when the move starts, against the list as it is then, so a Retry plans again. */
  plan: PositionUpdate[];
  /** Each planned row's write number. */
  attempts: Record<string, number>;
  /** Each planned row's position as the list showed it before this move. */
  before: Record<string, number>;
  /** Where the move put the row, so a Retry can put it there again in the list as it is then. */
  place: Place | null;
  /** The row's spot before and after the move, for a Retry's check. */
  spots: { from: Spot; to: Spot };
  /** Its place in this tab's chain of unsettled moves of the row, for a Retry's check. */
  chain: ChainedEdit<Spot> | null;
}

export interface SubtaskWrites {
  /** Adds a subtask at the end of the task's list, or says why not. */
  add: (taskId: string, title: string) => TextWriteResult;
  toggle: (taskId: string, subtaskId: string, done: boolean) => void;
  /** Renames a subtask, or says why not (also refused when it is not in this tab's list). */
  rename: (taskId: string, subtaskId: string, title: string) => TextWriteResult;
  remove: (taskId: string, subtaskId: string) => void;
  /** Moves a subtask to `position`, strictly between its new neighbours' positions. */
  move: (taskId: string, subtaskId: string, position: number) => void;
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

function setPositions(client: QueryClient, updates: readonly PositionUpdate[]) {
  const next = new Map(updates.map((update) => [update.id, update.position]));
  client.setQueryData<Subtask[]>(listKey, (rows) =>
    rows?.map((row) => {
      const position = next.get(row.id);
      return position === undefined ? row : { ...row, position };
    }),
  );
}

/**
 * Shows the numbers just read for the rows this tab's list already has, except rows an unsettled
 * move of this tab is placing, so a move made next plans against the list as the server holds it.
 * Only this tab's list changes; a row it has not loaded stays out of it.
 */
function showSaved(client: QueryClient, saved: readonly Placed[]) {
  const placing = new Set([...movesOf(client)].flatMap((move) => move.plan.map(({ id }) => id)));
  setPositions(
    client,
    saved.filter((row) => !placing.has(row.id)),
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
  chain: null,
});

const removeRequest = (id: string, subtaskId: string): RemoveRequest => ({
  id,
  subtaskId,
  attempt: 0,
  removed: null,
});

const moveRequest = (id: string, subtaskId: string, position: number): MoveRequest => ({
  id,
  subtaskId,
  position,
  plan: [],
  attempts: {},
  before: {},
  place: null,
  spots: { from: { position: null, order: [] }, to: { position: null, order: [] } },
  chain: null,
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

  /**
   * Says a failure in the toast and in the task's drawer, with one Retry for both; `retry` null
   * offers none. A later write of the same subtask field closes it.
   */
  const report = (
    copy: Parameters<typeof reportFailure>[1],
    error: unknown,
    retry: (() => void) | null,
    taskId: string,
    field: string,
  ) => {
    reportFailure(client, copy, error, isFinal(error) ? null : retry, { taskId, fields: [field] });
  };
  /** A new write of these subtask fields closes their earlier failures in the drawer. */
  const edited = (taskId: string, fields: string[]) => {
    saveFailures(client).edited(taskId, fields);
  };

  const { mutate: mutateAdd } = useMutation({
    mutationKey: subtaskWriteKey,
    mutationFn: ({ row }: AddRequest) => insertSubtask(row),
    onMutate: async (request) => {
      request.attempt = nextAttempt(fieldKey(request.row.id, "exists"));
      edited(request.id, [fieldKey(request.row.id, "exists")]);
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
      const retry = () => {
        // An add that timed out may have been saved: once the refetch lists it, nothing is left
        // to send. Otherwise the same row goes again; a duplicate reads back as saved.
        const listed = rowsOf(client)?.some((r) => r.id === row.id) ?? true;
        if (latest() && !listed && !isPendingDelete(client, taskId)) {
          mutateAdd(addRequest(taskId, row));
        }
      };
      report(SUBTASK_COPY.add, error, retry, taskId, fieldKey(row.id, "exists"));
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
      request.chain = fieldChains(fieldKey(request.subtaskId, request.edit.field));
      edited(request.id, [fieldKey(request.subtaskId, request.edit.field)]);
      await holdLists(client, [listKey]);
      const row = rowOf(client, request.id, request.subtaskId);
      request.before = row ? valueOf(row, request.edit.field) : null;
      if (request.before) request.chain.from(request.before.value);
      setField(client, request.subtaskId, request.edit);
    },
    onError: (error, request) => {
      const { id: taskId, subtaskId, edit, attempt, before } = request;
      if (error instanceof RowMissingError) {
        // Gone for this guest: drop it here too, and say so once.
        const wasShown = rowOf(client, taskId, subtaskId) !== undefined;
        drop(client, subtaskId);
        if (wasShown && !isPendingDelete(client, taskId)) {
          report(SUBTASK_COPY.edit, error, null, taskId, fieldKey(subtaskId, edit.field));
        }
        return;
      }
      const latest = () => isLatest(fieldKey(subtaskId, edit.field), attempt);
      if (!latest()) return;
      if (before) setField(client, subtaskId, before);
      if (isPendingDelete(client, taskId)) return;
      const key = fieldKey(subtaskId, edit.field);
      const { field } = edit;
      // Reads the row first, and sends again only if it still holds the value this edit was
      // made from (see retryCheck.ts).
      const retry = () => {
        if (!latest() || !shownRow(taskId, subtaskId)) return;
        void retryAfterCheck<Edit["field"]>({
          read: () => readSubtask(taskId, subtaskId),
          fields: [field],
          from: { [field]: request.chain?.values() ?? [] },
          to: { [field]: edit.value },
          send: () => {
            if (latest() && shownRow(taskId, subtaskId)) {
              mutateEdit(editRequest(taskId, subtaskId, edit));
            }
          },
          show: (server) => {
            if (latest()) setField(client, subtaskId, { field, value: server[field] } as Edit);
          },
          changed: () => {
            if (!latest()) return;
            reportSaveFailure(client, {
              message: CHANGED_ELSEWHERE,
              retry: null,
              spot: { taskId, fields: [key] },
            });
          },
          gone: () => {
            drop(client, subtaskId);
            report(SUBTASK_COPY.edit, new RowMissingError(), null, taskId, key);
          },
          failed: (readError) => {
            report(SUBTASK_COPY.edit, readError, retry, taskId, key);
          },
        });
      };
      report(SUBTASK_COPY.edit, error, retry, taskId, key);
    },
    onSettled: (_data, error, { id, chain }) => {
      chain?.settle(error === null);
      settleSubtaskWrite(client, id);
    },
  });

  const { mutate: mutateRemove } = useMutation({
    mutationKey: subtaskWriteKey,
    mutationFn: ({ id, subtaskId }: RemoveRequest) => deleteSubtask(id, subtaskId),
    onMutate: async (request) => {
      request.attempt = nextAttempt(fieldKey(request.subtaskId, "exists"));
      edited(request.id, [fieldKey(request.subtaskId, "exists")]);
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
      const retry = () => {
        if (latest() && shownRow(taskId, subtaskId)) {
          mutateRemove(removeRequest(taskId, subtaskId));
        }
      };
      report(SUBTASK_COPY.remove, error, retry, taskId, fieldKey(subtaskId, "exists"));
    },
    onSettled: (_data, _error, { id }) => {
      settleSubtaskWrite(client, id);
    },
  });

  const { mutate: mutateMove } = useMutation({
    mutationKey: subtaskWriteKey,
    mutationFn: ({ id, plan }: MoveRequest) => updateSubtaskPositions(id, plan),
    onMutate: async (request) => {
      const { id: taskId, subtaskId, position } = request;
      request.chain = moveChains(fieldKey(subtaskId, "position"));
      edited(taskId, [fieldKey(subtaskId, "position")]);
      await holdLists(client, [listKey]);
      const rows = (rowsOf(client) ?? []).filter((row) => row.task_id === taskId);
      request.spots.from = {
        position: rows.find((row) => row.id === subtaskId)?.position ?? null,
        order: orderOf(rows),
      };
      request.chain.from(request.spots.from);
      request.plan = planSubtaskMove(rows, subtaskId, position);
      movesOf(client).add(request);
      // Every row is numbered here, after the await, with the plan: continuations run in the order
      // of the calls, so a re-space and a later move of one of its rows keep the order they were
      // made in, and the later move's failure is not mistaken for an overtaken one.
      for (const { id } of request.plan) {
        request.attempts[id] = nextAttempt(fieldKey(id, "position"));
        const row = rows.find((r) => r.id === id);
        if (row) request.before[id] = row.position;
      }
      setPositions(client, request.plan);
      const placed = (rowsOf(client) ?? []).filter((row) => row.task_id === taskId);
      request.place = placeOf(placed, subtaskId);
      request.spots.to = {
        position: placed.find((row) => row.id === subtaskId)?.position ?? null,
        order: orderOf(placed),
      };
    },
    onError: (error, request) => {
      const { id: taskId, subtaskId, position, plan, attempts, before, place } = request;
      const latest = (id: string) => isLatest(fieldKey(id, "position"), attempts[id] ?? -1);
      const missing = error instanceof RowMissingError;
      const wasShown = rowOf(client, taskId, subtaskId) !== undefined;
      // Each row goes back to where it was, unless a later write has placed it since.
      setPositions(
        client,
        plan.flatMap(({ id }) => {
          const previous = before[id];
          return previous !== undefined && latest(id) ? [{ id, position: previous }] : [];
        }),
      );
      // Some of a re-space's rows may have been saved: the list is refetched, like after any
      // write, once no other write holds it, so a refetch never lands between queued writes.
      if (missing) drop(client, subtaskId);
      if (isPendingDelete(client, taskId)) return;
      if (missing) {
        if (wasShown)
          report(SUBTASK_COPY.move, error, null, taskId, fieldKey(subtaskId, "position"));
        return;
      }
      if (!latest(subtaskId)) return;
      const key = fieldKey(subtaskId, "position");
      const { spots } = request;
      // Reads where the row is saved now first, and moves it again only if it is still where it
      // was before this move: at the same number, or between the same neighbours after a re-space
      // elsewhere (see retryCheck.ts and savedPlace).
      const retry = () => {
        if (!latest(subtaskId) || !shownRow(taskId, subtaskId)) return;
        let saved: Placed[] = [];
        void retryAfterCheck<"place">({
          read: async () => {
            saved = await readSubtaskPlaces(taskId);
            return saved.some((row) => row.id === subtaskId)
              ? {
                  place: savedPlace(
                    saved,
                    subtaskId,
                    request.chain?.values() ?? [spots.from],
                    spots.to,
                  ),
                }
              : null;
          },
          fields: ["place"],
          from: { place: ["from"] },
          to: { place: "to" },
          send: () => {
            if (!latest(subtaskId) || !shownRow(taskId, subtaskId)) return;
            // The numbers may have changed since (another tab re-spaced the list): place the row
            // as the person did, among the rows as just read, and plan the write from them too,
            // so a stale number here can't call for a re-space the saved list doesn't need.
            const again = place ? positionAtPlace(saved, subtaskId, place) : position;
            showSaved(client, saved);
            mutateMove(moveRequest(taskId, subtaskId, again));
          },
          // The list as saved now, read again once no other write holds it.
          show: () => {
            void holdLists(client, [listKey]).then(() => {
              releaseLists(client, [listKey]);
            });
          },
          changed: () => {
            if (!latest(subtaskId)) return;
            reportSaveFailure(client, {
              message: CHANGED_ELSEWHERE,
              retry: null,
              spot: { taskId, fields: [key] },
            });
          },
          gone: () => {
            drop(client, subtaskId);
            report(SUBTASK_COPY.move, new RowMissingError(), null, taskId, key);
          },
          failed: (readError) => {
            report(SUBTASK_COPY.move, readError, retry, taskId, key);
          },
        });
      };
      report(SUBTASK_COPY.move, error, retry, taskId, key);
    },
    onSettled: (_data, error, request) => {
      movesOf(client).delete(request);
      request.chain?.settle(error === null);
      settleSubtaskWrite(client, request.id);
    },
  });

  const add = useCallback(
    (taskId: string, title: string) => {
      const rows = rowsOf(client);
      if (!rows || isPendingDelete(client, taskId)) return "refused";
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
      if (!parsed.success) return refusalOf(title);
      mutateAdd(addRequest(taskId, parsed.data));
      return "sent";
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
      if (!title.success) return refusalOf(raw);
      if (!row) return "refused";
      if (row.title !== title.data) {
        mutateEdit(editRequest(taskId, subtaskId, { field: "title", value: title.data }));
      }
      return "sent";
    },
    [mutateEdit, shownRow],
  );

  const remove = useCallback(
    (taskId: string, subtaskId: string) => {
      if (shownRow(taskId, subtaskId)) mutateRemove(removeRequest(taskId, subtaskId));
    },
    [mutateRemove, shownRow],
  );

  const move = useCallback(
    (taskId: string, subtaskId: string, raw: number) => {
      const position = positionSchema.safeParse(raw);
      const row = shownRow(taskId, subtaskId);
      if (position.success && row && row.position !== position.data) {
        mutateMove(moveRequest(taskId, subtaskId, position.data));
      }
    },
    [mutateMove, shownRow],
  );

  return { add, toggle, rename, remove, move };
}
