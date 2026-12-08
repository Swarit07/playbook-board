import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { dismissToast, showToast } from "../../../components/toast/toastStore";

/** A failed edit, said in its toast and in the open drawer. */
export interface SaveError {
  /** Fixed copy, the same as the toast's. */
  message: string;
  /**
   * Sends the failed fields again once, and clears the error in both places. Absent for a
   * failure Retry cannot fix, such as a name already taken.
   */
  onRetry?: () => void;
}

interface Failure extends SaveError {
  toastId: number;
  /** Fields not edited since the failure. Once none are left, the failure is out of date. */
  remaining: Set<string>;
}

interface Store {
  failures: Map<string, Failure[]>;
  latest: ReadonlyMap<string, SaveError>;
  /** Tasks whose latest failure is on screen, and how many places show it (useSaveError). */
  watched: Map<string, number>;
  listeners: Set<() => void>;
}

const stores = new WeakMap<QueryClient, Store>();

/** Clients whose board this page has left: nothing is reported for them any more. */
const silenced = new WeakSet<QueryClient>();

/**
 * The page has left this client's board: every failure reported from now on says nothing, and
 * the kept ones go. A Retry's check runs outside any write, so the quieting of the writes does
 * not reach its report; this does.
 */
export function silenceFailures(client: QueryClient): void {
  silenced.add(client);
  const store = storeOf(client);
  store.failures.clear();
  publish(store);
}

function storeOf(client: QueryClient): Store {
  let store = stores.get(client);
  if (!store) {
    store = { failures: new Map(), latest: new Map(), watched: new Map(), listeners: new Set() };
    stores.set(client, store);
  }
  return store;
}

function publish(store: Store) {
  const latest = new Map<string, SaveError>();
  for (const [id, list] of store.failures) {
    // A notice never hides a failure that Retry can still fix.
    const last = list.findLast((failure) => failure.onRetry !== undefined) ?? list.at(-1);
    if (last) {
      const { message, onRetry } = last;
      latest.set(id, onRetry ? { message, onRetry } : { message });
    }
  }
  store.latest = latest;
  for (const listener of store.listeners) listener();
}

/** What a place showing a failure says: its copy and whether it offers Retry. */
const said = (error: SaveError | undefined) =>
  error && `${error.message}${error.onRetry ? " Retry" : ""}`;

function drop(store: Store, id: string, failure: Failure) {
  const rest = (store.failures.get(id) ?? []).filter((f) => f !== failure);
  if (rest.length > 0) store.failures.set(id, rest);
  else store.failures.delete(id);
  dismissToast(failure.toastId);
}

/** The failed edits of one query client. */
export function saveFailures(client: QueryClient) {
  const store = storeOf(client);
  return {
    /**
     * Records a failure. `retry` is wrapped so it runs once, from either place, and clears the
     * failure and its toast first. Returns the wrapped retry, for the toast. With `retry` null
     * the failure is a notice: no Retry anywhere, and it closes with the drawer (closeNotices).
     * With `id` null the failure was not made from a drawer: it is said only in its toast, and
     * its Retry still runs once. `announced` is true when a place on screen now says this failure
     * anew (see useSaveError), so its toast need not say it too.
     */
    add(
      id: string | null,
      fields: readonly string[],
      message: string,
      retry: (() => void) | null,
    ): { retry: (() => void) | null; setToast: (toastId: number) => void; announced: boolean } {
      // Not made from a drawer: no drawer lists it, but its Retry still runs once.
      if (id === null) {
        let done = false;
        const once = retry
          ? () => {
              if (done) return;
              done = true;
              retry();
            }
          : null;
        return { retry: once, setToast: () => undefined, announced: false };
      }
      const onRetry = retry
        ? () => {
            if (!(store.failures.get(id) ?? []).includes(failure)) return;
            drop(store, id, failure);
            publish(store);
            retry();
          }
        : null;
      const failure: Failure = {
        message,
        toastId: -1,
        remaining: new Set(fields),
        ...(onRetry ? { onRetry } : {}),
      };
      const before = said(store.latest.get(id));
      store.failures.set(id, [...(store.failures.get(id) ?? []), failure]);
      publish(store);
      return {
        retry: onRetry,
        setToast: (toastId: number) => {
          failure.toastId = toastId;
        },
        // The drawer now says this failure, in words it was not saying: that change is announced.
        // A failure the drawer does not show leaves its words as they were.
        announced: store.watched.has(id) && said(store.latest.get(id)) !== before,
      };
    },
    /** The drawer closed or moved to another task: its notices are said and done. */
    closeNotices(id: string) {
      const notices = (store.failures.get(id) ?? []).filter((failure) => !failure.onRetry);
      for (const notice of notices) drop(store, id, notice);
      if (notices.length > 0) publish(store);
    },
    /** A new edit of these fields: a failure all of whose fields are edited again is closed. */
    edited(id: string, fields: readonly string[]) {
      const list = store.failures.get(id);
      if (!list) return;
      let changed = false;
      for (const failure of list) {
        for (const field of fields) failure.remaining.delete(field);
        if (failure.remaining.size === 0) {
          drop(store, id, failure);
          changed = true;
        }
      }
      if (changed) publish(store);
    },
  };
}

/** Where a write was made from a task's drawer: the task, and what the write changed there. */
export interface FailureSpot {
  taskId: string;
  /** What a later write of the same things replaces, such as an assignee or a label's name. */
  fields: readonly string[];
}

/**
 * Reports a failed write, the one way every write does: a toast with the failure's fixed copy
 * and, for a write made from a task's drawer (`spot`), the same in the drawer. One Retry serves
 * both and runs once; `retry` null offers none. `saidIn` names a task whose drawer says this
 * failure in its own words, such as the comment composer's: while that drawer is open, the toast
 * is shown without being announced. Returns the toast's id and the Retry as shown.
 */
export function reportSaveFailure(
  client: QueryClient,
  failure: {
    message: string;
    retry: (() => void) | null;
    spot?: FailureSpot;
    saidIn?: string;
  },
): { toastId: number; retry: (() => void) | null } {
  const { message, retry, spot, saidIn } = failure;
  if (silenced.has(client)) return { toastId: -1, retry: null };
  const recorded = saveFailures(client).add(
    spot?.taskId ?? null,
    spot?.fields ?? [],
    message,
    retry,
  );
  const onAction = recorded.retry;
  // The open drawer's alert says it, so the toast is shown without saying it a second time.
  const toastId = showToast({
    tone: "error",
    message,
    ...(onAction ? { action: { label: "Retry", onAction } } : {}),
    ...(recorded.announced || (saidIn !== undefined && storeOf(client).watched.has(saidIn))
      ? { quiet: true }
      : {}),
  });
  recorded.setToast(toastId);
  return { toastId, retry: onAction };
}

/**
 * The latest failed edit of a task that can still be retried, or null. The caller shows it in a
 * live region: while one does, a failure that changes what it says is not also announced by its
 * toast.
 */
export function useSaveError(id: string | null): SaveError | null {
  const store = storeOf(useQueryClient());
  useEffect(() => {
    if (id === null) return;
    store.watched.set(id, (store.watched.get(id) ?? 0) + 1);
    return () => {
      const left = (store.watched.get(id) ?? 1) - 1;
      if (left > 0) store.watched.set(id, left);
      else store.watched.delete(id);
    };
  }, [store, id]);
  const latest = useSyncExternalStore(
    (listener) => {
      store.listeners.add(listener);
      return () => {
        store.listeners.delete(listener);
      };
    },
    () => store.latest,
  );
  return id === null ? null : (latest.get(id) ?? null);
}
