import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { showToast } from "../../../components/toast/toastStore";
import { classifyDataError } from "../../board/data/errors";
import { taskMutationKey } from "../../board/data/mutationSupport";
import { saveFailures } from "../../board/data/saveFailures";

/*
 * What the team and label writes share. Their mutation keys sit under the task write key, so
 * TanStack Query's prefix matching gives them the task write scope (set as a default for that
 * key in createQueryClient): every write reaches the server in the order it was made, task writes
 * included. The leave-page prompt counts them for the same reason. Their variables never carry
 * `id`, `draft` or `input` unless they are for one task, so the drawer's save indicator only
 * sees the writes made for the task it shows.
 */

export type WriteKind = "members" | "labels" | "assignees" | "task-labels";

/** The mutation key of one kind of write, under the task write key. */
export const writeKey = (kind: WriteKind) => [...taskMutationKey, kind] as const;

/** One row of a join table, as the cache keeps it. */
export interface JoinRow {
  taskId: string;
  /** The member or label. */
  refId: string;
}

/** Postgres error codes the writes act on. */
export const UNIQUE_VIOLATION = "23505";
export const FOREIGN_KEY_VIOLATION = "23503";

/** A write that matched no row: the member or label is gone for this guest. Retry cannot help. */
export class RowMissingError extends Error {
  constructor() {
    super("The row no longer exists");
    this.name = "RowMissingError";
  }
}

/** A label name already in use, ignoring case. Retry cannot help. */
export class NameTakenError extends Error {
  constructor() {
    super("The name is already in use");
    this.name = "NameTakenError";
  }
}

/** A join row refused because its task, or its member or label, is gone. Retry cannot help. */
export class LinkGoneError extends Error {
  readonly gone: "task" | "ref";

  constructor(gone: "task" | "ref") {
    super(gone === "task" ? "The task no longer exists" : "The member or label no longer exists");
    this.name = "LinkGoneError";
    this.gone = gone;
  }
}

/** Whether a failure is final: Retry is not offered for these. */
export const isFinal = (error: unknown) =>
  error instanceof RowMissingError ||
  error instanceof NameTakenError ||
  error instanceof LinkGoneError;

/** What each write says when it fails, and when what it acted on is gone. Never a name. */
export interface WriteCopy {
  failed: string;
  /** For a missing row, or a join whose member or label is gone. */
  gone: string;
}

const TASK_GONE = "This task no longer exists.";
/** Said when a label name is already used, ignoring case. */
export const NAME_TAKEN = "A label with that name already exists.";

const NEXT = {
  offline: "Check your connection and retry.",
  forbidden: "Your session cannot change this board. Reload the page.",
  session_expired: "Your session has expired. Reload the page, then retry.",
  missing: "Reload the page, then try again.",
  unknown: "Retry in a moment.",
} as const;

/** Fixed copy for a failed write: what happened and what to do next. */
export function describeWriteError(copy: WriteCopy, error: unknown): string {
  if (error instanceof NameTakenError) return NAME_TAKEN;
  if (error instanceof LinkGoneError) return error.gone === "task" ? TASK_GONE : copy.gone;
  if (error instanceof RowMissingError) return copy.gone;
  return `${copy.failed} ${NEXT[classifyDataError(error, navigator.onLine)]}`;
}

/** Shows a failed write's toast, with Retry unless the failure is final. */
export function failureToast(copy: WriteCopy, error: unknown, retry: () => void): number {
  return showToast({
    tone: "error",
    message: describeWriteError(copy, error),
    ...(isFinal(error) ? {} : { action: { label: "Retry", onAction: retry } }),
  });
}

/** Where a write was made from a task's drawer: the task, and what the write changed there. */
export interface FailureSpot {
  taskId: string;
  /** What a later write of the same thing replaces, such as `assignees` or a label's name. */
  field: string;
}

/**
 * Reports a failed write. Made from a task's drawer, it is also said in the drawer, where the
 * toast cannot be reached; one Retry serves both and runs once. `retry` null offers none.
 */
export function reportFailure(
  client: QueryClient,
  copy: WriteCopy,
  error: unknown,
  retry: (() => void) | null,
  spot?: FailureSpot,
): void {
  if (!spot) {
    if (retry) failureToast(copy, error, retry);
    else showToast({ tone: "error", message: describeWriteError(copy, error) });
    return;
  }
  const message = describeWriteError(copy, error);
  const failures = saveFailures(client);
  if (!retry) {
    failures
      .notice(spot.taskId, [spot.field], message)
      .setToast(showToast({ tone: "error", message }));
    return;
  }
  const failure = failures.add(spot.taskId, [spot.field], message, retry);
  failure.setToast(
    showToast({ tone: "error", message, action: { label: "Retry", onAction: failure.retry } }),
  );
}

/**
 * Unsettled writes per cached list, per query client. A list is refetched only when the last
 * write touching it settles, so a refetch never lands between two writes and shows a row that a
 * queued write has already taken out.
 */
const pending = new WeakMap<QueryClient, Map<string, number>>();

const hashOf = (key: QueryKey) => JSON.stringify(key);

/** Counts a write against each list it touches and stops their in-flight fetches. */
export async function holdLists(client: QueryClient, keys: readonly QueryKey[]): Promise<void> {
  const counts = pending.get(client) ?? new Map<string, number>();
  pending.set(client, counts);
  for (const key of keys) counts.set(hashOf(key), (counts.get(hashOf(key)) ?? 0) + 1);
  await Promise.all(keys.map((key) => client.cancelQueries({ queryKey: key })));
}

/** Releases a write's lists and refetches each one no other write still holds. */
export function releaseLists(client: QueryClient, keys: readonly QueryKey[]): void {
  const counts = pending.get(client);
  for (const key of keys) {
    const left = Math.max(0, (counts?.get(hashOf(key)) ?? 1) - 1);
    counts?.set(hashOf(key), left);
    if (left === 0) void client.invalidateQueries({ queryKey: key });
  }
}

/** Edit counts, so a failure or Retry can tell whether a later write has taken over. */
const counts = new Map<string, number>();

/** Starts a new write for `key` and returns its number. */
export function nextAttempt(key: string): number {
  const count = (counts.get(key) ?? 0) + 1;
  counts.set(key, count);
  return count;
}

/** Whether `attempt` is still the latest write for `key`. */
export const isLatest = (key: string, attempt: number) => counts.get(key) === attempt;
