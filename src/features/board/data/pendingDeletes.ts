import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

/**
 * A delete waits for its Undo toast to go, then is sent. Until it settles the task stays in the
 * cache, hidden from the board, so Undo puts it back exactly where it was and a refetch during
 * the wait cannot bring it back.
 */
export type PendingDelete = { phase: "waiting"; toastId: number } | { phase: "sending" };

interface Store {
  entries: Map<string, PendingDelete>;
  /** Tasks with an edit that failed while they were waiting to be deleted. */
  unsaved: Set<string>;
  hidden: ReadonlySet<string>;
  listeners: Set<() => void>;
}

const NONE: ReadonlySet<string> = new Set();
const stores = new WeakMap<QueryClient, Store>();

function storeOf(client: QueryClient): Store {
  let store = stores.get(client);
  if (!store) {
    store = { entries: new Map(), unsaved: new Set(), hidden: NONE, listeners: new Set() };
    stores.set(client, store);
  }
  return store;
}

function publish(store: Store) {
  store.hidden = new Set(store.entries.keys());
  for (const listener of store.listeners) listener();
}

/** The pending deletes of one query client, which lives as long as the app. */
export function pendingDeletes(client: QueryClient) {
  const store = storeOf(client);
  return {
    get: (id: string) => store.entries.get(id),
    entries: () => [...store.entries],
    set(id: string, entry: PendingDelete) {
      store.entries.set(id, entry);
      publish(store);
    },
    remove(id: string) {
      if (store.entries.delete(id)) publish(store);
    },
  };
}

/** Whether a task is waiting to be deleted or being deleted, and so hidden from the board. */
export function isPendingDelete(client: QueryClient, id: string): boolean {
  return storeOf(client).entries.has(id);
}

/** Remembers that an edit failed while the task was hidden, to say so if Undo brings it back. */
export function noteUnsavedWhileHidden(client: QueryClient, id: string): void {
  storeOf(client).unsaved.add(id);
}

/** Whether an edit failed while the task was hidden, forgetting it once asked. */
export function takeUnsavedWhileHidden(client: QueryClient, id: string): boolean {
  return storeOf(client).unsaved.delete(id);
}

/** The ids of tasks waiting to be deleted or being deleted. */
export function usePendingDeletes(): ReadonlySet<string> {
  const store = storeOf(useQueryClient());
  return useSyncExternalStore(
    (listener) => {
      store.listeners.add(listener);
      return () => {
        store.listeners.delete(listener);
      };
    },
    () => store.hidden,
  );
}
