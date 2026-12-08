import type { AuthError } from "@supabase/supabase-js";
import { onlineManager, type MutationCache, type QueryClient } from "@tanstack/react-query";
import { dismissAllToasts, dismissToast, showToast } from "../../components/toast/toastStore";
import { taskMutationKey } from "../board/data/mutationSupport";
import { pendingDeletes } from "../board/data/pendingDeletes";
import { failedDrafts } from "../task/data/failedDrafts";
import { exclusive } from "./ensureSession";
import { replacePage } from "./page";
import { forgetGuestStorage, markSessionEnded } from "./sessionMark";
import { sessionView } from "./sessionView";

/** The one auth call ending a session needs. `supabase.auth` satisfies it. */
export interface EndAuth {
  signOut(): Promise<{ error: AuthError | null }>;
}

export type EndOutcome = { ended: true } | { ended: false; reason: "offline" | "failed" };

export const END_OFFLINE_COPY =
  "You appear to be offline. Starting a new guest session needs a connection. Check your connection, then try again.";

export const END_FAILED_COPY =
  "Could not start a new guest session. Check your connection, then try again.";

/** Added to the failure when ending had already dropped writes of this tab. */
export const END_DROPPED_COPY = "Changes still saving may not have been saved.";

/** The browser's online and offline events, which the client follows by default. */
function browserEvents(setOnline: (online: boolean) => void) {
  const online = () => {
    setOnline(true);
  };
  const offline = () => {
    setOnline(false);
  };
  window.addEventListener("online", online);
  window.addEventListener("offline", offline);
  return () => {
    window.removeEventListener("online", online);
    window.removeEventListener("offline", offline);
  };
}

/** Holds the client offline, deaf to reconnects: whatever tries to start pauses for good. */
function holdWrites(): void {
  onlineManager.setEventListener(() => undefined);
  onlineManager.setOnline(false);
}

/** Lets writes run again, following the browser's connection as before. */
export function releaseWrites(): void {
  onlineManager.setEventListener(browserEvents);
  onlineManager.setOnline(navigator.onLine);
}

type Write = ReturnType<MutationCache["getAll"]>[number];

/**
 * The steps of a write that change what the board shows: the optimistic change, the result, the
 * rollback, toasts and Retry. `onSettled` stays: it only releases the write's holds on the lists
 * and its in-flight count, and refetches. Without it those counts would stay up, and after a failed
 * end every later write would skip its refetch.
 */
const NO_STEPS = {
  onMutate: undefined,
  onSuccess: undefined,
  onError: undefined,
};

/**
 * Takes a write's own steps away for good, so it ends touching nothing on screen: no rollback
 * into a cleared cache, no failure kept, no toast with Retry. It still settles, releasing what it
 * held. The hook that started the write hands its options over again after each render while the
 * write is pending; those come in without the steps as well.
 */
function quiet(write: Write): void {
  const set = write.setOptions.bind(write);
  write.setOptions = (options) => {
    set({ ...options, ...NO_STEPS });
  };
  write.setOptions(write.options);
}

/**
 * Stops every write of this page for good. Deletes waiting on Undo are dropped, not sent, and so
 * is every write still queued, paused or sending: the board they belong to is being left. A
 * removed mutation is never resumed, and holding the client offline pauses anything that reaches
 * its start after this, even one that was between its first steps when the cache was cleared. So
 * none of them can run later, under this guest or the next. A request already on the wire
 * finishes with the token it was sent with, and quietly: whatever it answers changes nothing
 * on screen, though it still releases its holds and refetches when it settles. Returns whether
 * anything unsaved was dropped.
 */
export function stopWrites(client: QueryClient): boolean {
  holdWrites();
  const deletes = pendingDeletes(client);
  const waiting = deletes.entries();
  for (const [id, entry] of waiting) {
    deletes.remove(id);
    if (entry.phase === "waiting") dismissToast(entry.toastId);
  }
  const writing = client.isMutating({ mutationKey: taskMutationKey }) > 0;
  const writes = client.getMutationCache();
  for (const write of writes.getAll()) quiet(write);
  void client.cancelQueries();
  writes.clear();
  return waiting.length > 0 || writing;
}

const sealed = new WeakSet<QueryClient>();

/**
 * Keeps the cleared caches empty for the rest of the page. A write that was between its first
 * steps when they were cleared can still put its optimistic row back, or start: whatever is added
 * from now on is removed at once, a write after it is quieted. The page shows no board again: it
 * is replaced, or reloaded from the card.
 */
function seal(client: QueryClient): void {
  if (sealed.has(client)) return;
  sealed.add(client);
  const queries = client.getQueryCache();
  queries.subscribe((event) => {
    if (event.type === "added") queries.remove(event.query);
  });
  const writes = client.getMutationCache();
  writes.subscribe((event) => {
    if (event.type !== "added") return;
    quiet(event.mutation as Write);
    writes.remove(event.mutation);
  });
}

/**
 * Forgets what the page holds of the guest: the query and mutation caches, failed comment drafts,
 * toasts and their Retry or Undo actions, and seals the caches so nothing comes back. Stores
 * without a clear function (failed saves, the counters of the write hooks) go with the page,
 * which is replaced or reloaded next.
 */
export function forgetInMemory(client: QueryClient): void {
  client.clear();
  seal(client);
  failedDrafts(client).remove(() => true);
  dismissAllToasts();
}

/** Lets subscribers see the cleared caches, so the leave prompt has nothing left to ask about. */
const nextTask = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * Ends this guest session on purpose. In order: writes stop, the board leaves the screen, the
 * guest signs out and the mark is written (together, under the session lock), every store of the
 * guest is cleared, and the page is replaced by Sign in. Refused while offline, before anything
 * happens. Refused too when signing out fails: the writes already dropped stay dropped, and the
 * failure says so when there were any, but nothing else is cleared, and the board comes back with
 * what the server holds.
 */
export async function endGuestSession(
  client: QueryClient,
  auth: EndAuth,
  leave: (path: string) => void = replacePage,
): Promise<EndOutcome> {
  if (!onlineManager.isOnline() || !navigator.onLine) return { ended: false, reason: "offline" };

  const dropped = stopWrites(client);
  const view = sessionView(client);
  view.set({ kind: "ending" });

  try {
    await exclusive(async () => {
      const { error } = await auth.signOut();
      if (error) throw error;
      markSessionEnded();
    });
  } catch {
    releaseWrites();
    void client.invalidateQueries();
    view.returnToApp();
    showToast({
      tone: "error",
      message: dropped ? `${END_FAILED_COPY} ${END_DROPPED_COPY}` : END_FAILED_COPY,
    });
    return { ended: false, reason: "failed" };
  }

  forgetInMemory(client);
  forgetGuestStorage();
  await nextTask();
  leave("/sign-in");
  return { ended: true };
}
