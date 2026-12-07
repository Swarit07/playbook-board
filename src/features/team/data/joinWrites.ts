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
import { WRITE_TIMEOUT_MS } from "../../../lib/withDeadline";
import { isPendingDelete } from "../../board/data/pendingDeletes";
import { saveFailures } from "../../board/data/saveFailures";
import { dropRow, listOf, nameTaken, optimisticRow, putRow } from "./namedRowWrites";
import { joinChangeSchema, type NewNamedRow } from "./schemas";
import {
  LinkGoneError,
  holdLists,
  isFinal,
  isLatest,
  nextAttempt,
  releaseLists,
  reportFailure,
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
    remove: (taskId: string, ids: string[]) => Promise<void>;
    add: (taskId: string, ids: string[]) => Promise<void>;
    insertRow: (row: NewNamedRow) => Promise<void>;
  };
}

/**
 * One change to one task's members or labels: the ids to add and the ids to take off. `id` is
 * the task's id, so the drawer's save indicator for that task counts it (taskIdOfWrite reads it).
 */
interface ChangeRequest {
  id: string;
  add: string[];
  remove: string[];
  /** Each id's write number when this change was made, so a later change to it wins. */
  attempts: Record<string, number>;
  /** Whether each id was on the task in the cache before this change, for its rollback. */
  before: Record<string, boolean>;
  /** Set for create-and-attach: the row to create first. */
  row?: NewNamedRow;
  /** Whether that row has been saved. */
  created?: boolean;
}

export interface JoinWrites {
  /**
   * Applies what the user changed in the picker: `shown` is the picker's selection as rendered,
   * `next` the selection after the change. Ids in `next` but not `shown` are added (only ids this
   * tab knows); ids in `shown` but not `next` are taken off. Nothing else is touched, so a row
   * another tab added, or one the picker did not show yet, is never removed. Does nothing until
   * the list and the join table have loaded, or for a task waiting to be deleted.
   */
  set: (taskId: string, next: readonly string[], shown: readonly string[]) => void;
  /**
   * Creates a member or label and adds it to the task. False if the name is invalid or taken, or
   * the list and the join table have not loaded.
   */
  createAndAttach: (taskId: string, name: string) => boolean;
}

const refsOf = (rows: readonly JoinRow[] | undefined, taskId: string) =>
  (rows ?? []).filter((r) => r.taskId === taskId).map((r) => r.refId);

/** Puts one id on a task in the join cache, or takes it off. */
function place(client: QueryClient, key: QueryKey, taskId: string, refId: string, on: boolean) {
  client.setQueryData<JoinRow[]>(key, (rows) => {
    if (!rows) return rows;
    const has = rows.some((r) => r.taskId === taskId && r.refId === refId);
    if (on && !has) return [...rows, { taskId, refId }];
    if (!on && has) return rows.filter((r) => !(r.taskId === taskId && r.refId === refId));
    return rows;
  });
}

/**
 * Changes to tasks' members or labels, sent as deltas: a delete of the ids taken off, then an
 * ON CONFLICT DO NOTHING insert of the ids added. Both are idempotent, so a change that failed
 * partway or committed after its deadline converges when Retry sends the same delta again. Each
 * (task, id) pair counts its own writes: a failure undoes, and Retry resends, only the ids no
 * later change has touched.
 */
export function useJoinWrites(config: JoinConfig): JoinWrites {
  const client = useQueryClient();
  const { kind, joinKey, listKey, copy, api } = config;
  const pairKey = (taskId: string, refId: string) => `${kind}:${taskId}:${refId}`;
  /** A failure's field in the drawer: one per id, so a change to Dee leaves Bo's Retry. */
  const fieldOf = (refId: string) => `${kind}:${refId}`;

  /**
   * Ids that exist in the list or are being added to it, so a member added a moment ago can be
   * assigned at once and a removed one is never added back.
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
   * Whether both the list and the join table have loaded. Until they have, nothing is known about
   * the task's rows, so no change is made: "not loaded" must never read as "empty".
   */
  const loaded = useCallback(
    () => client.getQueryData(listKey) !== undefined && client.getQueryData(joinKey) !== undefined,
    [client, joinKey, listKey],
  );

  const { mutate } = useMutation({
    mutationKey: writeKey(kind),
    mutationFn: async (request: ChangeRequest) => {
      if (request.row && !request.created) {
        await api.insertRow(request.row);
        request.created = true;
      }
      if (request.remove.length > 0) await api.remove(request.id, request.remove);
      if (request.add.length > 0) await api.add(request.id, request.add);
    },
    onMutate: async (request) => {
      const { id: taskId, add, remove } = request;
      for (const refId of [...add, ...remove]) {
        request.attempts[refId] = nextAttempt(pairKey(taskId, refId));
      }
      // A new change closes earlier failures of the ids it touches, and any notice of this kind.
      saveFailures(client).edited(taskId, [kind, ...[...add, ...remove].map(fieldOf)]);
      await holdLists(client, request.row ? [listKey, joinKey] : [joinKey]);
      const current = refsOf(client.getQueryData<JoinRow[]>(joinKey), taskId);
      for (const refId of [...add, ...remove]) request.before[refId] = current.includes(refId);
      if (request.row) putRow(client, listKey, optimisticRow(request.row));
      for (const refId of remove) place(client, joinKey, taskId, refId, false);
      for (const refId of add) place(client, joinKey, taskId, refId, true);
    },
    onError: (error, request) => {
      const { id: taskId, row, created } = request;
      const latest = (refId: string) =>
        isLatest(pairKey(taskId, refId), request.attempts[refId] ?? -1);
      // A row that was never saved leaves the list, whatever happens to the join.
      if (row && !created) dropRow(client, listKey, row.id);
      // Each id goes back to how it was, unless a later change has touched it since. An id is
      // never put back once its member or label has been removed in this tab.
      for (const refId of [...request.add, ...request.remove]) {
        if (!latest(refId)) continue;
        const on = (request.before[refId] ?? false) && known([refId]).length > 0;
        place(client, joinKey, taskId, refId, on);
      }
      const refGone = error instanceof LinkGoneError && error.gone === "ref";
      let refetched: Promise<unknown> = Promise.resolve();
      if (error instanceof LinkGoneError) {
        const gone = error.gone === "task" ? queryKeys.tasks() : listKey;
        refetched = client.invalidateQueries({ queryKey: gone });
      }
      const retryable = () => loaded() && !isPendingDelete(client, taskId);
      /** What the failure still concerns; null once later changes own every id. */
      const pending = () => {
        const add = request.add.filter(latest);
        const remove = request.remove.filter(latest);
        // A task waiting to be deleted, or deleted since, needs no word either.
        const tasks = client.getQueryData<{ id: string }[]>(queryKeys.tasks());
        const deleted = tasks !== undefined && !tasks.some((task) => task.id === taskId);
        if (
          (add.length === 0 && remove.length === 0) ||
          isPendingDelete(client, taskId) ||
          deleted
        ) {
          return null;
        }
        return { add, remove };
      };
      const spotFor = (ids: readonly string[]) => ({ taskId, fields: ids.map(fieldOf) });

      if (row && !created) {
        const ids = pending();
        if (!ids) return;
        const retryCreate = () => {
          if (!retryable() || !latest(row.id)) return;
          // A create that timed out may have been saved: the refetch then lists the row, and
          // only the attach is left. Otherwise the row is sent again with the same id; a
          // duplicate reads back as saved.
          const listed = listOf(client, listKey).some((r) => r.id === row.id);
          mutate(change(taskId, [row.id], [], listed ? undefined : row));
        };
        const retry = isFinal(error) ? null : retryCreate;
        reportFailure(client, copy.create, error, retry, spotFor([...ids.add, ...ids.remove]));
        return;
      }

      /**
       * Says the failure. `settled` is whether the list's read settled before the deadline, which
       * does not mean it succeeded: a failed or paused read settles too, and leaves the old list.
       */
      const report = (settled: boolean) => {
        const ids = pending();
        if (!ids) return;
        // The same delta again, for the ids no later change has touched and that still exist.
        const rest = () => ({
          add: known(ids.add.filter(latest)),
          remove: ids.remove.filter(latest),
        });
        const resend = () => {
          if (!retryable()) return;
          const still = rest();
          if (still.add.length > 0 || still.remove.length > 0) {
            mutate(change(taskId, still.add, still.remove));
          }
        };
        const left = rest();
        // Past the deadline Retry is offered anyway: it checks again what exists when pressed.
        const canRetry = refGone
          ? !settled || left.add.length > 0 || left.remove.length > 0
          : !isFinal(error);
        const spot = spotFor([...ids.add, ...ids.remove]);
        reportFailure(client, row ? copy.attach : copy.set, error, canRetry ? resend : null, spot);
      };

      if (!refGone) {
        report(false);
        return;
      }
      // A gone member or label: say it once the list has been read again, so Retry offers only
      // the rest. Not awaited here, so the write queue moves on; bounded by the write deadline.
      let deadline: ReturnType<typeof setTimeout> | undefined;
      void Promise.race([
        // A read that fails settles too.
        refetched.then(
          () => true,
          () => true,
        ),
        new Promise<boolean>((resolve) => {
          deadline = setTimeout(() => {
            resolve(false);
          }, WRITE_TIMEOUT_MS);
        }),
      ]).then((settled) => {
        clearTimeout(deadline);
        report(settled);
      });
    },
    onSettled: (_data, _error, request) => {
      releaseLists(client, request.row ? [listKey, joinKey] : [joinKey]);
      void client.invalidateQueries({ queryKey: queryKeys.taskActivity(request.id) });
    },
  });

  const set = useCallback(
    (taskId: string, next: readonly string[], shown: readonly string[]) => {
      const parsed = joinChangeSchema.safeParse({ taskId, next, shown });
      if (!parsed.success || isPendingDelete(client, taskId) || !loaded()) return;
      const add = known(parsed.data.next.filter((id) => !parsed.data.shown.includes(id)));
      const remove = parsed.data.shown.filter((id) => !parsed.data.next.includes(id));
      if (add.length > 0 || remove.length > 0) mutate(change(taskId, add, remove));
    },
    [client, known, loaded, mutate],
  );

  const createAndAttach = useCallback(
    (taskId: string, rawName: string) => {
      const rows = listOf(client, listKey);
      const color = LABEL_COLORS[rows.length % LABEL_COLORS.length];
      const parsed = config.newRow.safeParse({ id: crypto.randomUUID(), name: rawName, color });
      if (!parsed.success || isPendingDelete(client, taskId) || !loaded()) return false;
      if (!joinChangeSchema.safeParse({ taskId, next: [], shown: [] }).success) return false;
      if (config.uniqueNames && nameTaken(rows, parsed.data.name)) return false;
      mutate(change(taskId, [parsed.data.id], [], parsed.data));
      return true;
    },
    [client, config, listKey, loaded, mutate],
  );

  return { set, createAndAttach };
}

function change(id: string, add: string[], remove: string[], row?: NewNamedRow): ChangeRequest {
  return {
    id,
    add,
    remove,
    attempts: {},
    before: {},
    ...(row ? { row, created: false } : {}),
  };
}
