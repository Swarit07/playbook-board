import { useEffect, useRef, type ReactNode } from "react";
import { supabase } from "../../lib/supabase";
import { ConfigMissingCard } from "./ConfigMissingCard";
import type { SessionAuth } from "./ensureSession";
import { LaunchFailedCard } from "./LaunchFailedCard";
import { useGuestSession } from "./useGuestSession";

interface SessionGateProps {
  children: ReactNode;
  /** Shown while the session starts. Defaults to an empty page with a polite status. */
  waiting?: ReactNode;
}

/**
 * Renders its children once a guest session exists. Before that it shows a quiet waiting
 * state; if the app is not configured or the session cannot start, a full-page card.
 */
export function SessionGate({ children, waiting }: SessionGateProps) {
  if (!supabase.ok) return <ConfigMissingCard problems={supabase.problems} />;
  return (
    <GuestSession auth={supabase.client.auth} waiting={waiting}>
      {children}
    </GuestSession>
  );
}

function GuestSession({ auth, children, waiting }: SessionGateProps & { auth: SessionAuth }) {
  const { state, retry } = useGuestSession(auth);

  // After Retry succeeds, the card that held focus is gone: move focus to the page that replaced it.
  const failedBefore = useRef(false);
  useEffect(() => {
    if (state.status === "failed") failedBefore.current = true;
    if (state.status === "ready" && failedBefore.current) {
      failedBefore.current = false;
      document.getElementById("main")?.focus();
    }
  }, [state.status]);

  if (state.status === "ready") return children;
  if (state.status === "failed")
    return <LaunchFailedCard failure={state.failure} onRetry={retry} />;
  return (
    waiting ?? (
      <div role="status" className="min-h-dvh bg-(--canvas)">
        <span className="sr-only">Starting your guest session</span>
      </div>
    )
  );
}
