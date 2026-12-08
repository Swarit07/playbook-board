import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { queryKeys } from "../../../lib/queryKeys";
import { UNSAVABLE_TEXT, type TextWriteResult } from "../../../lib/storable";
import { readTaskFields, updateTask } from "./api";
import { TaskMissingError } from "./errors";
import { isPendingDelete, noteUnsavedWhileHidden } from "./pendingDeletes";
import { reportSaveFailure, saveFailures } from "./saveFailures";
import { invalidateAfter, rollBack, taskMutationKey, writeOptimistically } from "./mutationSupport";
import { CHANGED_ELSEWHERE, editChains, retryAfterCheck, type ChainedEdit } from "./retryCheck";
import { updateTaskInputSchema, type TaskPatch, type UpdateTaskInput } from "./schemas";
import type { Task } from "./types";

/** How long the drawer says "Saved" after a save, before going quiet. */
export const SAVED_SHOWN_MS = 2000;

type Field = keyof TaskPatch;

/** One attempt at an edit: the changed columns, and what each was before. */
interface UpdateRequest {
  id: string;
  patch: TaskPatch;
  /** Each field's edit count when this edit started, so a failure knows if it is out of date. */
  attempts: Partial<Record<Field, number>>;
  previous: Partial<Pick<Task, Field>>;
  /** Each field's place in this tab's chain of unsettled edits of it, for a Retry's check. */
  chains: Partial<Record<Field, ChainedEdit>>;
  /** Set when the failure path has already refetched the task list. */
  refetched: boolean;
}

/** How many times each field of each task has been edited: `<id>:<field>`. */
const editCounts = new Map<string, number>();

/** This tab's unsettled edits of each field, by `<id>:<field>` (see retryCheck.ts). */
const chains = editChains();

const fieldsOf = (patch: TaskPatch) => Object.keys(patch) as Field[];
const countKey = (id: string, field: Field) => `${id}:${field}`;

function pick(source: Partial<Record<Field, unknown>>, fields: Field[]): TaskPatch {
  return Object.fromEntries(fields.map((field) => [field, source[field]]));
}

/**
 * Returns a function that edits a task's title, priority, due date or description at once and
 * saves only the columns that changed. A failure puts back only the fields no later edit has
 * touched, and its Retry sends them again while they are still the latest edit.
 *
 * Input the schema refuses is never sent and never throws: text the database cannot store
 * returns "unsavable", for the field to say so; anything else refused, or a task not in the
 * list, returns "refused". "sent" also covers an edit that changed nothing.
 */
export function useUpdateTask(): (input: UpdateTaskInput) => TextWriteResult {
  const client = useQueryClient();

  const { mutate } = useMutation({
    mutationKey: taskMutationKey,
    mutationFn: ({ id, patch }: UpdateRequest) => updateTask(id, patch),
    onMutate: (request) => {
      const { id, patch } = request;
      for (const field of fieldsOf(patch)) {
        const count = (editCounts.get(countKey(id, field)) ?? 0) + 1;
        editCounts.set(countKey(id, field), count);
        request.attempts[field] = count;
        request.chains[field] = chains(countKey(id, field));
      }
      saveFailures(client).edited(id, fieldsOf(patch));
      return writeOptimistically(client, (tasks) =>
        tasks.map((task) => {
          if (task.id !== id) return task;
          request.previous = pick(task, fieldsOf(patch));
          for (const field of fieldsOf(patch)) request.chains[field]?.from(task[field]);
          return { ...task, ...patch };
        }),
      );
    },
    onError: (error, request) => {
      const { id, patch, attempts, previous } = request;
      // Fields edited again since this edit started belong to that later edit.
      const current = fieldsOf(patch).filter(
        (field) => editCounts.get(countKey(id, field)) === attempts[field],
      );
      if (current.length === 0) return;
      // No Retry for a card waiting to be deleted, like a stale edit: the refetch sorts it out.
      // Should Undo bring the card back, the person is told this edit was not saved.
      if (isPendingDelete(client, id)) {
        noteUnsavedWhileHidden(client, id);
        return;
      }

      const tasks = client.getQueryData<Task[]>(queryKeys.tasks());
      const restored = tasks?.map((task) =>
        task.id === id ? { ...task, ...pick(previous, current) } : task,
      );
      const missing = error instanceof TaskMissingError;
      const spot = { taskId: id, fields: current };
      const isStill = (field: Field) => editCounts.get(countKey(id, field)) === attempts[field];
      // Reads the task first, and sends again only the fields the server still holds as they
      // were when this edit was made (see retryCheck.ts).
      const retry = () => {
        const still = current.filter(isStill);
        if (still.length === 0) return;
        void retryAfterCheck<Field>({
          read: () => readTaskFields(id),
          fields: still,
          from: Object.fromEntries(still.map((f) => [f, request.chains[f]?.values() ?? []])),
          to: patch,
          send: (fields) => {
            const now = fields.filter(isStill);
            if (now.length > 0) mutate(attempt(id, pick(patch, now)));
          },
          show: (server, fields) => {
            const now = fields.filter(isStill);
            if (now.length === 0) return;
            client.setQueryData<Task[]>(queryKeys.tasks(), (rows) =>
              rows?.map((task) => (task.id === id ? { ...task, ...pick(server, now) } : task)),
            );
          },
          changed: (fields) => {
            if (!fields.some(isStill)) return;
            reportSaveFailure(client, { message: CHANGED_ELSEWHERE, retry: null, spot });
          },
          gone: () => {
            rollBack(client, undefined, new TaskMissingError(), "save", null, spot);
            void client.invalidateQueries({ queryKey: queryKeys.tasks() });
          },
          failed: (readError) => {
            rollBack(client, undefined, readError, "save", retry, spot);
          },
        });
      };
      if (missing) {
        rollBack(client, { previous: restored }, error, "save", null, spot);
        request.refetched = true;
        void client.invalidateQueries({ queryKey: queryKeys.tasks() });
        return;
      }
      // Offered in the toast and in the drawer; either one retries once and clears both.
      rollBack(client, { previous: restored }, error, "save", retry, spot);
    },
    onSettled: (_data, error, { id, refetched, chains: chained }) => {
      for (const chain of Object.values(chained)) chain.settle(error === null);
      invalidateAfter(client, id, refetched);
    },
  });

  return useCallback(
    (input: UpdateTaskInput): TextWriteResult => {
      const parsed = updateTaskInputSchema.safeParse(input);
      if (!parsed.success) {
        const unsavable = parsed.error.issues.some((issue) => issue.message === UNSAVABLE_TEXT);
        return unsavable ? "unsavable" : "refused";
      }
      const { id, patch } = parsed.data;
      const task = client.getQueryData<Task[]>(queryKeys.tasks())?.find((t) => t.id === id);
      if (!task) return "refused";
      const changed = fieldsOf(patch).filter((field) => task[field] !== patch[field]);
      if (changed.length > 0) mutate(attempt(id, pick(patch, changed)));
      return "sent";
    },
    [client, mutate],
  );
}

function attempt(id: string, patch: TaskPatch): UpdateRequest {
  return { id, patch, attempts: {}, previous: {}, chains: {}, refetched: false };
}
