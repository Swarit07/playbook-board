import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { useCallback } from "react";
import { sameName } from "../../../lib/names";
import { queryKeys } from "../../../lib/queryKeys";
import { saveFailures } from "../../board/data/saveFailures";
import type { Task } from "../../board/data/types";
import type { Member } from "../types";
import { colorSchema, type NamedRowPatch, type NewNamedRow } from "./schemas";
import type * as z from "zod";
import {
  RowMissingError,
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
import {
  CHANGED_ELSEWHERE,
  editChains,
  retryAfterCheck,
  type ChainedEdit,
} from "../../board/data/retryCheck";
import { reportSaveFailure } from "../../board/data/saveFailures";

/** A member or a label: the same columns. */
export type NamedRow = Member;

type Field = keyof NamedRowPatch;

export interface NamedRowConfig {
  kind: "members" | "labels";
  listKey: QueryKey;
  /** The join table that refers to these rows, emptied by cascade when one is removed. */
  joinKey: QueryKey;
  newRow: z.ZodType<NewNamedRow>;
  name: z.ZodType<string>;
  /** Labels: unique per guest, ignoring case. */
  uniqueNames: boolean;
  copy: { add: WriteCopy; rename: WriteCopy; recolor: WriteCopy; remove: WriteCopy };
  api: {
    insert: (row: NewNamedRow) => Promise<void>;
    update: (id: string, patch: NamedRowPatch) => Promise<void>;
    remove: (id: string) => Promise<void>;
    /** The row's name and color as saved now, or null when it is gone, for a Retry's check. */
    read: (id: string) => Promise<{ name: string; color: string } | null>;
  };
}

/** The row as the cache keeps it until the saved one is read back. `user_id` is never sent. */
export const optimisticRow = (row: NewNamedRow): NamedRow => ({
  ...row,
  user_id: "",
  created_at: new Date().toISOString(),
});

export const listOf = (client: QueryClient, key: QueryKey) =>
  client.getQueryData<NamedRow[]>(key) ?? [];

/** Whether `name` is taken by another row of the list, ignoring case. */
export const nameTaken = (rows: readonly NamedRow[], name: string, except?: string) =>
  rows.some((row) => row.id !== except && sameName(row.name, name));

/** Puts a row into a list if it is not there, in creation order as the list is read. */
export function putRow(client: QueryClient, key: QueryKey, row: NamedRow) {
  client.setQueryData<NamedRow[]>(key, (rows) =>
    rows && !rows.some((r) => r.id === row.id)
      ? [...rows, row].sort((a, b) => a.created_at.localeCompare(b.created_at))
      : rows,
  );
}

/** Takes a row out of a list. */
export function dropRow(client: QueryClient, key: QueryKey, id: string) {
  client.setQueryData<NamedRow[]>(key, (rows) => rows?.filter((r) => r.id !== id));
}

interface AddRequest {
  row: NewNamedRow;
}

interface EditRequest {
  rowId: string;
  /** The task whose drawer the edit was made from, so a failure is said there too. */
  taskId?: string;
  patch: NamedRowPatch;
  attempts: Partial<Record<Field, number>>;
  previous: NamedRowPatch;
  /** Each field's place in this tab's chain of unsettled edits of it, for a Retry's check. */
  chains: Partial<Record<Field, ChainedEdit>>;
}

interface RemoveRequest {
  rowId: string;
  /** The task whose drawer the removal was made from, so a failure is said there too. */
  taskId?: string;
  removed: { row: NamedRow | null; joins: JoinRow[] };
}

export interface NamedRowWrites {
  /** Adds a row and returns its id, or null when the name is invalid or, for labels, taken. */
  add: (input: { name: string; color: string }) => string | null;
  /**
   * False when the name is invalid or taken; nothing is sent. Given `taskId`, the drawer the
   * change was made from, a failure is also said there.
   */
  rename: (id: string, name: string, taskId?: string) => boolean;
  recolor: (id: string, color: string, taskId?: string) => boolean;
  remove: (id: string, taskId?: string) => void;
}

const editKey = (kind: string, id: string, field: Field) => `${kind}:${id}:${field}`;
/** This tab's unsettled edits of each field, by edit key (see retryCheck.ts). */
const chains = editChains();
/** Where a failure from a task's drawer is said, and what a later write of it replaces. */
const spotOf = (taskId: string | undefined, field: string) =>
  taskId === undefined ? undefined : { taskId, fields: [field] };
const fieldsOf = (patch: NamedRowPatch) => Object.keys(patch) as Field[];
/** The named fields of a patch or a row. A stored color reads back as one of the six. */
const pick = (source: Partial<Record<Field, string>>, fields: Field[]): NamedRowPatch =>
  Object.fromEntries(fields.map((field) => [field, source[field]]));

/**
 * Optimistic writes for members or labels. Each failure undoes only its own change. Edits are
 * counted per row and field, so a failure that a later edit has overtaken is silent and its
 * Retry sends only what is still the latest edit. Removing a row takes its join rows out of the
 * cache at once, as the database's cascade does.
 */
export function useNamedRowWrites(config: NamedRowConfig): NamedRowWrites {
  const client = useQueryClient();
  const { kind, listKey, joinKey, copy, api } = config;

  const { mutate: mutateAdd } = useMutation({
    mutationKey: writeKey(kind),
    mutationFn: ({ row }: AddRequest) => api.insert(row),
    onMutate: async ({ row }) => {
      await holdLists(client, [listKey]);
      putRow(client, listKey, optimisticRow(row));
    },
    onError: (error, request) => {
      dropRow(client, listKey, request.row.id);
      const retry = () => {
        if (!listOf(client, listKey).some((r) => r.id === request.row.id)) mutateAdd(request);
      };
      reportFailure(client, copy.add, error, isFinal(error) ? null : retry);
    },
    onSettled: () => {
      releaseLists(client, [listKey]);
    },
  });

  const { mutate: mutateEdit } = useMutation({
    mutationKey: writeKey(kind),
    mutationFn: ({ rowId, patch }: EditRequest) => api.update(rowId, patch),
    onMutate: async (request) => {
      for (const field of fieldsOf(request.patch)) {
        request.attempts[field] = nextAttempt(editKey(kind, request.rowId, field));
        request.chains[field] = chains(editKey(kind, request.rowId, field));
      }
      if (request.taskId !== undefined) {
        const fields = fieldsOf(request.patch).map((f) => editKey(kind, request.rowId, f));
        saveFailures(client).edited(request.taskId, fields);
      }
      await holdLists(client, [listKey, joinKey]);
      client.setQueryData<NamedRow[]>(listKey, (rows) =>
        rows?.map((row) => {
          if (row.id !== request.rowId) return row;
          request.previous = pick(row, fieldsOf(request.patch));
          for (const field of fieldsOf(request.patch)) request.chains[field]?.from(row[field]);
          return { ...row, ...request.patch };
        }),
      );
    },
    onError: (error, request) => {
      const { rowId, patch, attempts, previous, taskId } = request;
      const which = patch.name === undefined ? copy.recolor : copy.rename;
      const spot = spotOf(taskId, editKey(kind, rowId, fieldsOf(patch)[0] ?? "name"));
      if (error instanceof RowMissingError) {
        // Gone for this guest: drop it here too. Silent if this tab had already taken it out.
        const known = listOf(client, listKey).some((row) => row.id === rowId);
        dropRow(client, listKey, rowId);
        client.setQueryData<JoinRow[]>(joinKey, (rows) => rows?.filter((r) => r.refId !== rowId));
        if (known) reportFailure(client, which, error, null, spot);
        return;
      }
      const current = fieldsOf(patch).filter((field) =>
        isLatest(editKey(kind, rowId, field), attempts[field] ?? -1),
      );
      if (current.length === 0) return;
      client.setQueryData<NamedRow[]>(listKey, (rows) =>
        rows?.map((row) => (row.id === rowId ? { ...row, ...pick(previous, current) } : row)),
      );
      const isStill = (field: Field) =>
        isLatest(editKey(kind, rowId, field), attempts[field] ?? -1);
      // Reads the row first, and sends again only the fields it still holds as they were when
      // this edit was made (see retryCheck.ts).
      const retry = () => {
        const still = current.filter(isStill);
        if (still.length === 0) return;
        void retryAfterCheck<Field, Partial<Record<Field, string>>>({
          read: () => config.api.read(rowId),
          fields: still,
          from: Object.fromEntries(still.map((f) => [f, request.chains[f]?.values() ?? []])),
          to: patch,
          send: (fields) => {
            const now = fields.filter(isStill);
            if (now.length > 0) mutateEdit(editRequest(rowId, pick(patch, now), taskId));
          },
          show: (server, fields) => {
            const now = fields.filter(isStill);
            if (now.length === 0) return;
            client.setQueryData<NamedRow[]>(listKey, (rows) =>
              rows?.map((row) => (row.id === rowId ? { ...row, ...pick(server, now) } : row)),
            );
          },
          changed: (fields) => {
            if (!fields.some(isStill)) return;
            reportSaveFailure(client, {
              message: CHANGED_ELSEWHERE,
              retry: null,
              ...(spot ? { spot } : {}),
            });
          },
          gone: () => {
            dropRow(client, listKey, rowId);
            client.setQueryData<JoinRow[]>(joinKey, (rows) =>
              rows?.filter((r) => r.refId !== rowId),
            );
            reportFailure(client, which, new RowMissingError(), null, spot);
          },
          failed: (readError) => {
            reportFailure(client, which, readError, retry, spot);
          },
        });
      };
      reportFailure(client, which, error, isFinal(error) ? null : retry, spot);
    },
    onSettled: (_data, error, request) => {
      for (const chain of Object.values(request.chains)) chain.settle(error === null);
      releaseLists(client, [listKey, joinKey]);
    },
  });

  const { mutate: mutateRemove } = useMutation({
    mutationKey: writeKey(kind),
    mutationFn: ({ rowId }: RemoveRequest) => api.remove(rowId),
    onMutate: async (request) => {
      if (request.taskId !== undefined) {
        saveFailures(client).edited(request.taskId, [`${kind}:${request.rowId}:remove`]);
      }
      await holdLists(client, [listKey, joinKey]);
      request.removed = {
        row: listOf(client, listKey).find((row) => row.id === request.rowId) ?? null,
        joins: (client.getQueryData<JoinRow[]>(joinKey) ?? []).filter(
          (r) => r.refId === request.rowId,
        ),
      };
      dropRow(client, listKey, request.rowId);
      client.setQueryData<JoinRow[]>(joinKey, (rows) =>
        rows?.filter((r) => r.refId !== request.rowId),
      );
    },
    onError: (error, request) => {
      const { row, joins } = request.removed;
      if (row) putRow(client, listKey, row);
      const tasks = client.getQueryData<Task[]>(queryKeys.tasks());
      const taskExists = (id: string) => !tasks || tasks.some((task) => task.id === id);
      client.setQueryData<JoinRow[]>(joinKey, (rows) => {
        if (!rows) return rows;
        const back = joins.filter(
          (join) =>
            taskExists(join.taskId) &&
            !rows.some((r) => r.taskId === join.taskId && r.refId === join.refId),
        );
        return [...rows, ...back];
      });
      const retry = () => {
        if (listOf(client, listKey).some((r) => r.id === request.rowId)) {
          mutateRemove(removeRequest(request.rowId, request.taskId));
        }
      };
      const spot = spotOf(request.taskId, `${kind}:${request.rowId}:remove`);
      reportFailure(client, copy.remove, error, isFinal(error) ? null : retry, spot);
    },
    onSettled: (_data, _error, { removed }) => {
      releaseLists(client, [listKey, joinKey]);
      // The cascade's triggers write activity for every task the row was on.
      for (const taskId of new Set(removed.joins.map((join) => join.taskId))) {
        void client.invalidateQueries({ queryKey: queryKeys.taskActivity(taskId) });
      }
    },
  });

  const add = useCallback(
    (input: { name: string; color: string }) => {
      const parsed = config.newRow.safeParse({ id: crypto.randomUUID(), ...input });
      if (!parsed.success) return null;
      if (config.uniqueNames && nameTaken(listOf(client, listKey), parsed.data.name)) return null;
      mutateAdd({ row: parsed.data });
      return parsed.data.id;
    },
    [client, config, listKey, mutateAdd],
  );

  const edit = useCallback(
    (id: string, patch: NamedRowPatch, taskId?: string) => {
      const row = listOf(client, listKey).find((r) => r.id === id);
      if (!row) return false;
      const changed = fieldsOf(patch).filter((field) => row[field] !== patch[field]);
      if (changed.length > 0) mutateEdit(editRequest(id, pick(patch, changed), taskId));
      return true;
    },
    [client, listKey, mutateEdit],
  );

  const rename = useCallback(
    (id: string, raw: string, taskId?: string) => {
      const name = config.name.safeParse(raw);
      if (!name.success) return false;
      if (config.uniqueNames && nameTaken(listOf(client, listKey), name.data, id)) return false;
      return edit(id, { name: name.data }, taskId);
    },
    [client, config, edit, listKey],
  );

  const recolor = useCallback(
    (id: string, raw: string, taskId?: string) => {
      const color = colorSchema.safeParse(raw);
      return color.success && edit(id, { color: color.data }, taskId);
    },
    [edit],
  );

  const remove = useCallback(
    (id: string, taskId?: string) => {
      if (listOf(client, listKey).some((row) => row.id === id)) {
        mutateRemove(removeRequest(id, taskId));
      }
    },
    [client, listKey, mutateRemove],
  );

  return { add, rename, recolor, remove };
}

function editRequest(rowId: string, patch: NamedRowPatch, taskId?: string): EditRequest {
  return {
    rowId,
    patch,
    attempts: {},
    previous: {},
    chains: {},
    ...(taskId === undefined ? {} : { taskId }),
  };
}

function removeRequest(rowId: string, taskId?: string): RemoveRequest {
  return {
    rowId,
    removed: { row: null, joins: [] },
    ...(taskId === undefined ? {} : { taskId }),
  };
}
