import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { ensureSession, type SessionAuth } from "./ensureSession";
import { classifyLaunchFailure, type LaunchFailure } from "./launchFailure";

export type GuestSessionState =
  | { status: "pending" }
  | { status: "ready"; session: Session }
  | { status: "failed"; failure: LaunchFailure };

export function useGuestSession(auth: SessionAuth) {
  const [state, setState] = useState<GuestSessionState>({ status: "pending" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    ensureSession(auth).then(
      (session) => {
        if (current) setState({ status: "ready", session });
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
