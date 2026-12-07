import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { useCallback } from "react";
import type * as z from "zod";
import { LABEL_COLORS } from "../../../lib/colors";
import { queryKeys } from "../../../lib/queryKeys";
import { isPendingDelete } from "../../board/data/pendingDeletes";
import { dropRow, listOf, nameTaken, optimisticRow, putRow } from "./namedRowWrites";
import { joinSetSchema, type NewNamedRow } from "./schemas";
import {
  LinkGoneError,
  failureToast,
  holdLists,
  isLatest,
  nextAttempt,
  releaseLists,
  writeKey,
  type JoinRow,
  type WriteCopy,
} from "./writeSupport";

export interface JoinConfig {
  kind: "assignees" | "task-labels";
  /** The kind of the writes that add members or labels. */
  listKind: "members" | "labels";
  joinKey: QueryKey;
  /** The members or labels the join refers to. */
  listKey: QueryKey;
  copy: { set: WriteCopy; create: WriteCopy; attach: WriteCopy };
  /** The new row, as its table checks it. */
  newRow: z.ZodType<NewNamedRow>;
  uniqueNames: boolean;
  api: {
    read: (taskId: string) => Promise<string[]>;
    remove: (taskId: string, ids: string[]) => Promise<void>;
    add: (taskId: string, ids: string[]) => Promise<void>;
    insertRow: (row: NewNamedRow) => Promise<void>;
  };
}

/**
 * A write for one task. `id` is the task's id, so the drawer's save indicator for that task
 * counts it (taskIdOfWrite reads `id`).
 */
interface SetRequest {
  id: string;
  /** Every member or label the task should have. */
  desired: string[];
  attempt: number;
  /** What this tab showed on the task before this write: its rollback, and all it may delete. */
  previous: string[];
  /** Set for create-and-attach: the row to create first. */
  row?: NewNamedRow;
  /** Whether that row has been saved. */
  created?: boolean;
}

export interface JoinWrites {
  /**
   * Gives the task exactly these members or labels. Ids the task already has are kept; new ids
   * this tab does not know are dropped. Does nothing until the list and the join table have
   * loaded.
   */
  set: (taskId: string, ids: readonly string[]) => void;
  /**
   * Creates a member or label and adds it to the task. False if the name is invalid or taken, or
   * the list and the join table have not loaded.
   */
  createAndAttach: (taskId: string, name: string) => boolean;
}

const refsOf = (rows: readonly JoinRow[] | undefined, taskId: string) =>
  (rows ?? []).filter((r) => r.taskId === taskId).map((r) => r.refId);

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** Replaces one task's rows in a join list. */
function setRefs(client: QueryClient, key: QueryKey, taskId: string, ids: readonly string[]) {
  client.setQueryData<JoinRow[]>(key, (rows) =>
    rows
      ? [...rows.filter((r) => r.taskId !== taskId), ...ids.map((refId) => ({ taskId, refId }))]
      : rows,
  );
}

/**
 * Brings one task's rows on the server toward `desired`, sending only the difference from what
 * the server holds now: one delete, one ON CONFLICT DO NOTHING insert. Only rows in `shown` (what
 * this tab showed on the task when the write was made) can be deleted, so a row another tab added
 * is never removed by a tab that did not show it. Reading first makes it right even when an
 * earlier write failed partway or committed after its deadline, and makes Retry converge.
 */
async function syncJoin(
  api: JoinConfig["api"],
  taskId: string,
  desired: readonly string[],
  shown: readonly string[],
) {
  const current = await api.read(taskId);
  const gone = current.filter((id) => !desired.includes(id) && shown.includes(id));
  const added = desired.filter((id) => !current.includes(id));
  if (gone.length > 0) await api.remove(taskId, gone);
  if (added.length > 0) await api.add(taskId, added);
}

/**
 * Setting a task's members or labels, and creating one and adding it in a single step. Writes
 * are counted per task, so a failure that a later write for the same task has overtaken is
 * silent, and Retry sends the latest wish again, diffed against the server at that moment.
 */
export function useJoinWrites(config: JoinConfig): JoinWrites {
  const client = useQueryClient();
  const { kind, joinKey, listKey, copy, api } = config;
  const attemptKey = (taskId: string) => `${kind}:${taskId}`;

  /**
   * Ids that exist in the list or are being added to it, so a member added a moment ago can be
   * assigned at once and a rollback never brings back a removed row.
   */
  const known = useCallback(
    (ids: readonly string[]) => {
      const rows = listOf(client, listKey);
      const adding = client
        .getMutationCache()
        .findAll({ mutationKey: writeKey(config.listKind), status: "pending" })
        .map((mutation) => (mutation.state.variables as { row?: { id?: unknown } }).row?.id);
      return ids.filter((id) => rows.some((row) => row.id === id) || adding.includes(id));
    },
    [client, config.listKind, listKey],
  );

  /**
   * The ids a set may send for a task. Invariant: a set deletes only rows that this tab showed on
   * the task and the caller left out; it never deletes a row the caller listed, and never one this
   * tab did not show (syncJoin enforces the second half). An id the task already shows is kept
   * even if this tab's list is out of date; only ids new to the task must be known. A member or
   * label removed in this tab has already left the join cache, so it is dropped.
   */
  const keep = useCallback(
    (taskId: string, ids: readonly string[]) => {
      const current = refsOf(client.getQueryData<JoinRow[]>(joinKey), taskId);
      return ids.filter((id) => current.includes(id) || known([id]).length > 0);
    },
    [client, joinKey, known],
  );

  /**
   * Whether both the list and the join table have loaded. Until they have, nothing is known about
   * the task's rows, so no write is planned: "not loaded" must never read as "empty".
   */
  const loaded = useCallback(
    () => client.getQueryData(listKey) !== undefined && client.getQueryData(joinKey) !== undefined,
    [client, joinKey, listKey],
  );

  const { mutate } = useMutation({
    mutationKey: writeKey(kind),
    mutationFn: async (request: SetRequest) => {
      if (request.row && !request.created) {
        await api.insertRow(request.row);
        request.created = true;
      }
      await syncJoin(api, request.id, request.desired, request.previous);
    },
    onMutate: async (request) => {
      request.attempt = nextAttempt(attemptKey(request.id));
      await holdLists(client, request.row ? [listKey, joinKey] : [joinKey]);
      request.previous = refsOf(client.getQueryData<JoinRow[]>(joinKey), request.id);
      if (request.row) putRow(client, listKey, optimisticRow(request.row));
      setRefs(client, joinKey, request.id, request.desired);
    },
    onError: (error, request) => {
      const { id: taskId, row, created } = request;
      const latest = isLatest(attemptKey(taskId), request.attempt);
      // A row that was never saved leaves the list, whatever happens to the join.
      if (row && !created) dropRow(client, listKey, row.id);
      if (latest) setRefs(client, joinKey, taskId, known(request.previous));
      if (error instanceof LinkGoneError) {
        const gone = error.gone === "task" ? queryKeys.tasks() : listKey;
        void client.invalidateQueries({ queryKey: gone });
      }
      // A later write for this task owns its state; a task waiting to be deleted needs no toast.
      if (!latest || isPendingDelete(client, taskId)) return;
      if (row && !created) {
        failureToast(copy.create, error, () => {
          if (!loaded() || isPendingDelete(client, taskId)) return;
          // A create that timed out may have been saved: the refetch then lists the row, and
          // only the attach is left. Otherwise the row is sent again with the same id; a
          // duplicate reads back as saved.
          const listed = listOf(client, listKey).some((r) => r.id === row.id);
          const refs = refsOf(client.getQueryData<JoinRow[]>(joinKey), taskId);
          const desired = refs.includes(row.id) ? refs : [...refs, row.id];
          mutate(request0(taskId, desired, listed ? undefined : row));
        });
        return;
      }
      failureToast(row ? copy.attach : copy.set, error, () => {
        if (
          !isLatest(attemptKey(taskId), request.attempt) ||
          isPendingDelete(client, taskId) ||
          !loaded()
        ) {
          return;
        }
        mutate(request0(taskId, keep(taskId, request.desired)));
      });
    },
    onSettled: (_data, _error, request) => {
      releaseLists(client, request.row ? [listKey, joinKey] : [joinKey]);
      void client.invalidateQueries({ queryKey: queryKeys.taskActivity(request.id) });
    },
  });

  const set = useCallback(
    (taskId: string, ids: readonly string[]) => {
      const parsed = joinSetSchema.safeParse({ taskId, ids });
      if (!parsed.success || isPendingDelete(client, taskId) || !loaded()) return;
      const desired = keep(taskId, parsed.data.ids);
      const current = refsOf(client.getQueryData<JoinRow[]>(joinKey), taskId);
      if (sameSet(desired, current)) return;
      mutate(request0(taskId, desired));
    },
    [client, joinKey, keep, loaded, mutate],
  );

  const createAndAttach = useCallback(
    (taskId: string, rawName: string) => {
      const rows = listOf(client, listKey);
      const color = LABEL_COLORS[rows.length % LABEL_COLORS.length];
      const parsed = config.newRow.safeParse({ id: crypto.randomUUID(), name: rawName, color });
      if (!parsed.success || isPendingDelete(client, taskId) || !loaded()) return false;
      if (!joinSetSchema.safeParse({ taskId, ids: [] }).success) return false;
      if (config.uniqueNames && nameTaken(rows, parsed.data.name)) return false;
      const refs = refsOf(client.getQueryData<JoinRow[]>(joinKey), taskId);
      mutate(request0(taskId, [...refs, parsed.data.id], parsed.data));
      return true;
    },
    [client, config, joinKey, listKey, loaded, mutate],
  );

  return { set, createAndAttach };
}

function request0(id: string, desired: string[], row?: NewNamedRow): SetRequest {
  return { id, desired, attempt: 0, previous: [], ...(row ? { row, created: false } : {}) };
}
