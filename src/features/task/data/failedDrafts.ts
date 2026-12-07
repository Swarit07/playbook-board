import type { QueryClient } from "@tanstack/react-query";
import { dismissToast } from "../../../components/toast/toastStore";
import { commentWriteKey } from "./support";

/**
 * A comment whose send failed. Its text is kept here, in memory only (never in storage, never
 * logged), so a failure never costs the person what they wrote: the drawer can put it back in the
 * composer and offer Retry, as the toast does.
 */
export interface FailedDraft {
  /** The comment's id, sent again by Retry so a send that was saved is not posted twice. */
  commentId: string;
  taskId: string;
  body: string;
  /** The failure toast, closed when the draft is retried, sent again or discarded. */
  toastId: number | null;
  /** Sends the comment again, once; does nothing while it cannot be sent. */
  retry: () => void;
}

type Listener = () => void;

/**
 * Removes the failed sends of these comments from the mutation cache, which would otherwise keep
 * their text in memory until it collects them.
 */
function forgetFailedSends(client: QueryClient, commentIds: readonly string[]) {
  const cache = client.getMutationCache();
  for (const mutation of cache.findAll({ mutationKey: commentWriteKey, status: "error" })) {
    const variables = mutation.state.variables as { row?: { id?: unknown } } | undefined;
    if (commentIds.some((id) => id === variables?.row?.id)) cache.remove(mutation);
  }
}

function createStore(client: QueryClient) {
  let drafts: readonly FailedDraft[] = [];
  const listeners = new Set<Listener>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  return {
    subscribe: (listener: Listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** How many failed drafts there are, on every task. */
    count: () => drafts.length,
    /** The task's oldest failed draft, so every failed text gets its turn. */
    first: (taskId: string) => drafts.find((draft) => draft.taskId === taskId) ?? null,
    find: (commentId: string) => drafts.find((draft) => draft.commentId === commentId) ?? null,
    add: (draft: FailedDraft) => {
      drafts = [...drafts, draft];
      changed();
    },
    /** Forgets drafts, closes their toasts and drops their failed sends from memory. */
    remove: (match: (draft: FailedDraft) => boolean) => {
      const gone = drafts.filter(match);
      if (gone.length === 0) return;
      drafts = drafts.filter((draft) => !match(draft));
      for (const { toastId } of gone) if (toastId !== null) dismissToast(toastId);
      forgetFailedSends(
        client,
        gone.map((draft) => draft.commentId),
      );
      changed();
    },
  };
}

const stores = new WeakMap<QueryClient, ReturnType<typeof createStore>>();

/** The failed drafts of one query client: a new client, as after a new session, starts empty. */
export function failedDrafts(client: QueryClient) {
  const existing = stores.get(client);
  if (existing) return existing;
  const store = createStore(client);
  stores.set(client, store);
  return store;
}
