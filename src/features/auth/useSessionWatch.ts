import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect } from "react";
import { onRefusal } from "../../lib/requestGuard";
import { forgetInMemory, stopWrites } from "./endSession";
import type { SessionAuth } from "./ensureSession";
import { ENDED_MARK, isSessionEnded } from "./sessionMark";
import { sessionView } from "./sessionView";

/** The auth calls a tab needs to notice that its guest changed elsewhere. */
export interface WatchAuth extends Pick<SessionAuth, "getSession"> {
  onAuthStateChange(callback: (event: AuthChangeEvent, session: Session | null) => void): {
    data: { subscription: { unsubscribe(): void } };
  };
}

/**
 * Stops this tab from showing or writing to a board its browser has left. Another tab ending the
 * session writes the mark; another tab starting a different guest changes the stored user, which
 * supabase-js tells every tab; and the request guard refuses a request that would go out as
 * another guest, or as no guest after an end. Either way this tab stops its writes for good,
 * forgets the board and says why. The stored session is checked again when the board mounts, in
 * case the end came between the gate's read and this watch, and when Back restores the page. A
 * sign-out on its own is not a signal: the server rejecting a stored session also signs out, and
 * that path is left as it is.
 *
 * It subscribes in a layout effect, before any child's first request starts.
 */
export function useSessionWatch(auth: WatchAuth, userId: string): void {
  const client = useQueryClient();

  useLayoutEffect(() => {
    const leave = (reason: "ended" | "switched") => {
      const view = sessionView(client);
      if (view.get().kind !== "live") return;
      const lost = stopWrites(client);
      forgetInMemory(client);
      view.set({ kind: "left", reason, lost });
    };
    // Ended only when no session is stored: a session of this guest beside the mark is live.
    const check = () => {
      auth.getSession().then(
        ({ data }) => {
          const stored = data.session?.user.id;
          if (stored === undefined) {
            if (isSessionEnded()) leave("ended");
          } else if (stored !== userId) {
            leave("switched");
          }
        },
        () => undefined,
      );
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === ENDED_MARK && event.newValue !== null) leave("ended");
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) check();
    };
    const { data } = auth.onAuthStateChange((_event, session) => {
      if (session && session.user.id !== userId) leave("switched");
    });
    // Synchronous, so the refused request's own steps are already quiet when its answer arrives.
    const stopRefusals = onRefusal((refusal) => {
      if (refusal === "other-guest") leave("switched");
      else if (isSessionEnded()) leave("ended");
    });
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    check();
    return () => {
      data.subscription.unsubscribe();
      stopRefusals();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [auth, client, userId]);
}
