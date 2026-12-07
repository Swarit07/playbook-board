import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { dismissToast } from "../../../components/toast/toastStore";
import { queryKeys } from "../../../lib/queryKeys";
import { updateTask } from "./api";
import { TaskMissingError } from "./errors";
import { isPendingDelete } from "./pendingDeletes";
import { invalidateAfter, rollBack, taskMutationKey, writeOptimistically } from "./mutationSupport";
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
  /** Set when the failure path has already refetched the task list. */
  refetched: boolean;
}

/** How many times each field of each task has been edited: `<id>:<field>`. */
const editCounts = new Map<string, number>();
/** The open failure toast for each task, closed when that task is edited again. */
const failureToasts = new Map<string, number>();

const fieldsOf = (patch: TaskPatch) => Object.keys(patch) as Field[];
const countKey = (id: string, field: Field) => `${id}:${field}`;

function pick(source: Partial<Record<Field, unknown>>, fields: Field[]): TaskPatch {
  return Object.fromEntries(fields.map((field) => [field, source[field]]));
}

function closeFailureToast(id: string) {
  const open = failureToasts.get(id);
  if (open !== undefined) {
    dismissToast(open);
    failureToasts.delete(id);
  }
}

/**
 * Returns a function that edits a task's title, priority, due date or description at once and
 * saves only the columns that changed. A failure puts back only the fields no later edit has
 * touched, and its Retry sends them again while they are still the latest edit.
 */
export function useUpdateTask(): (input: UpdateTaskInput) => void {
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
      }
      closeFailureToast(id);
      return writeOptimistically(client, (tasks) =>
        tasks.map((task) => {
          if (task.id !== id) return task;
          request.previous = pick(task, fieldsOf(patch));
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
      // No Retry for a card waiting to be deleted, like a stale edit: the refetch sorts it out.
      if (current.length === 0 || isPendingDelete(client, id)) return;

      const tasks = client.getQueryData<Task[]>(queryKeys.tasks());
      const restored = tasks?.map((task) =>
        task.id === id ? { ...task, ...pick(previous, current) } : task,
      );
      const missing = error instanceof TaskMissingError;
      const retry = () => {
        const still = current.filter(
          (field) => editCounts.get(countKey(id, field)) === attempts[field],
        );
        if (still.length > 0) mutate(attempt(id, pick(patch, still)));
      };
      failureToasts.set(
        id,
        rollBack(client, { previous: restored }, error, "save", missing ? null : retry),
      );
      if (missing) {
        request.refetched = true;
        void client.invalidateQueries({ queryKey: queryKeys.tasks() });
      }
    },
    onSettled: (_data, _error, { id, refetched }) => {
      invalidateAfter(client, id, refetched);
    },
  });

  return useCallback(
    (input: UpdateTaskInput) => {
      const { id, patch } = updateTaskInputSchema.parse(input);
      const task = client.getQueryData<Task[]>(queryKeys.tasks())?.find((t) => t.id === id);
      const changed = fieldsOf(patch).filter((field) => task?.[field] !== patch[field]);
      if (!task || changed.length === 0) return;
      mutate(attempt(id, pick(patch, changed)));
    },
    [client, mutate],
  );
}

function attempt(id: string, patch: TaskPatch): UpdateRequest {
  return { id, patch, attempts: {}, previous: {}, refetched: false };
}
