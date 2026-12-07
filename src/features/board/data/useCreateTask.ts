import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { positionBetween, sortByPosition } from "../../../lib/position";
import { queryKeys } from "../../../lib/queryKeys";
import { insertTask, type NewTask } from "./api";
import { TaskMissingError } from "./errors";
import { isPendingDelete } from "./pendingDeletes";
import { invalidateAfter, rollBack, taskMutationKey, writeOptimistically } from "./mutationSupport";
import { createTaskInputSchema, type CreateTaskInput } from "./schemas";
import { NO_NUMBER_YET, type Task } from "./types";

const NEW_TASK_TITLE = "Untitled task";

/** What is sent, and the optimistic row shown meanwhile. Retry sends the same draft, same id. */
interface CreateVariables {
  draft: NewTask;
  row: Task;
}

/**
 * Returns a function that adds an untitled task to the bottom of a column at once and saves it.
 * The returned row is the optimistic one: its id is final, its number is NO_NUMBER_YET until the
 * board refetches the saved row.
 */
export function useCreateTask(): (input: CreateTaskInput) => Task {
  const client = useQueryClient();

  const { mutate } = useMutation({
    mutationKey: taskMutationKey,
    mutationFn: ({ draft }: CreateVariables) => insertTask(draft),
    // A Retry may follow a create that was saved after all and already refetched: replace that
    // row rather than show the task twice.
    onMutate: ({ row }) =>
      writeOptimistically(client, (tasks) => [...tasks.filter((t) => t.id !== row.id), row]),
    onError: (error, variables, snapshot) => {
      // Deleted while its create was still out: nothing to show, and the refetch sorts it out.
      if (isPendingDelete(client, variables.draft.id)) return;
      const retry = () => {
        mutate(variables);
      };
      rollBack(client, snapshot, error, "create", error instanceof TaskMissingError ? null : retry);
    },
    onSettled: (_data, _error, { draft }) => {
      invalidateAfter(client, draft.id);
    },
  });

  return useCallback(
    (input: CreateTaskInput) => {
      const { status } = createTaskInputSchema.parse(input);
      const column = sortByPosition(
        (client.getQueryData<Task[]>(queryKeys.tasks()) ?? []).filter((t) => t.status === status),
      );
      const draft: NewTask = {
        id: crypto.randomUUID(),
        title: NEW_TASK_TITLE,
        status,
        position: positionBetween(column.at(-1)?.position ?? null, null),
      };
      const now = new Date().toISOString();
      const row: Task = {
        ...draft,
        user_id: "",
        number: NO_NUMBER_YET,
        description: null,
        priority: "normal",
        due_date: null,
        created_at: now,
        updated_at: now,
      };
      mutate({ draft, row });
      return row;
    },
    [client, mutate],
  );
}
