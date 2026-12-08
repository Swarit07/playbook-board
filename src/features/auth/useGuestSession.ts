import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { claimPageUser } from "../../lib/requestGuard";
import { resumeSession, type SessionAuth } from "./ensureSession";
import { classifyLaunchFailure, type LaunchFailure } from "./launchFailure";

export type GuestSessionState =
  | { status: "pending" }
  | { status: "ready"; session: Session }
  /** The last guest here ended their session on purpose: no new one is created unasked. */
  | { status: "ended" }
  | { status: "failed"; failure: LaunchFailure };

export function useGuestSession(auth: SessionAuth) {
  const [state, setState] = useState<GuestSessionState>({ status: "pending" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    resumeSession(auth).then(
      (session) => {
        if (!current) return;
        // Before the board mounts, so its first request already goes out as this page's guest.
        if (session) claimPageUser(session.user.id);
        setState(session ? { status: "ready", session } : { status: "ended" });
      },
      (error: unknown) => {
        if (current) {
          setState({ status: "failed", failure: classifyLaunchFailure(error, navigator.onLine) });
        }
      },
    );
    return () => {
      current = false;
    };
  }, [auth, attempt]);

  const retry = useCallback(() => {
    setState({ status: "pending" });
    setAttempt((n) => n + 1);
  }, []);

  return { state, retry };
}
