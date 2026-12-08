import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/queryKeys";
import { classifyDataError, describeDataError, type DataAction } from "./errors";
import { reportSaveFailure, type FailureSpot } from "./saveFailures";
import type { Task } from "./types";

export const taskMutationKey = [...queryKeys.tasks(), "mutation"] as const;

/**
 * Every task write shares this scope, so requests reach the server one after another in the order
 * they were made: a slow first move cannot land after a second move of the same card. Optimistic
 * updates still apply at once; only the requests queue. `createQueryClient` sets it as the default
 * for {@link taskMutationKey}, so a task write gets it from its key.
 */
export const taskWriteScope = { id: "task-writes" };

/**
 * Task mutations that have written optimistically and not yet settled, per query client. Counted
 * here rather than with isMutating(), which still includes mutations whose callbacks are running,
 * so two moves settling together would each wait for the other and neither would refetch.
 */
const inFlight = new WeakMap<QueryClient, number>();

export interface TasksSnapshot {
  previous: Task[] | undefined;
}

/** Cancels in-flight task fetches, snapshots the cache and writes the optimistic state. */
export async function writeOptimistically(
  client: QueryClient,
  update: (tasks: Task[]) => Task[],
): Promise<TasksSnapshot> {
  inFlight.set(client, (inFlight.get(client) ?? 0) + 1);
  await client.cancelQueries({ queryKey: queryKeys.tasks() });
  const previous = client.getQueryData<Task[]>(queryKeys.tasks());
  if (previous) client.setQueryData<Task[]>(queryKeys.tasks(), update(previous));
  return { previous };
}

/**
 * Restores the snapshot and reports the failure in human copy through the one failure path,
 * with Retry when `retry` is given, also in the drawer when the write was made there (`spot`).
 * Returns the toast's id.
 */
export function rollBack(
  client: QueryClient,
  snapshot: TasksSnapshot | undefined,
  error: unknown,
  action: DataAction,
  retry: (() => void) | null,
  spot?: FailureSpot,
): number {
  if (snapshot?.previous) client.setQueryData(queryKeys.tasks(), snapshot.previous);
  const message = describeDataError(action, classifyDataError(error, navigator.onLine));
  return reportSaveFailure(client, { message, retry, ...(spot ? { spot } : {}) }).toastId;
}

/**
 * Invalidates the task's activity, and the task list once no other task mutation is in flight, so
 * a refetch never lands between two quick moves and flickers a card back. Pass
 * `tasksAlreadyInvalidated` when the error path has already refetched the list.
 */
export function invalidateAfter(
  client: QueryClient,
  taskId: string,
  tasksAlreadyInvalidated = false,
): void {
  const remaining = Math.max(0, (inFlight.get(client) ?? 1) - 1);
  inFlight.set(client, remaining);
  void client.invalidateQueries({ queryKey: queryKeys.taskActivity(taskId) });
  if (remaining === 0 && !tasksAlreadyInvalidated) {
    void client.invalidateQueries({ queryKey: queryKeys.tasks() });
  }
}

/** The task a task write is for, from its variables: a create's draft, a move's input, or an edit. */
export function taskIdOfWrite(variables: unknown): string | null {
  if (typeof variables !== "object" || variables === null) return null;
  const { id, draft, input } = variables as {
    id?: unknown;
    draft?: { id?: unknown };
    input?: { id?: unknown };
  };
  const found = id ?? draft?.id ?? input?.id;
  return typeof found === "string" ? found : null;
}
