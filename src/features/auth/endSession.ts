import type { AuthError } from "@supabase/supabase-js";
import { onlineManager, type QueryClient } from "@tanstack/react-query";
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

/**
 * Stops every write of this page for good. Deletes waiting on Undo are dropped, not sent, and so
 * is every write still queued, paused or sending: the board they belong to is being left. A
 * removed mutation is never resumed, and holding the client offline pauses anything that reaches
 * its start after this, even one that was between its first steps when the cache was cleared. So
 * none of them can run later, under this guest or the next. A request already on the wire
 * finishes with the token it was sent with. Returns whether anything unsaved was dropped.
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
  void client.cancelQueries();
  client.getMutationCache().clear();
  return waiting.length > 0 || writing;
}

/**
 * Forgets what the page holds of the guest: the query and mutation caches, failed comment drafts,
 * toasts and their Retry or Undo actions. Stores without a clear function (failed saves, the
 * counters of the write hooks) go with the page, which is replaced next.
 */
export function forgetInMemory(client: QueryClient): void {
  client.clear();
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
