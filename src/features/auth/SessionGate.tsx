import type { ReactNode } from "react";
import { supabase } from "../../lib/supabase";
import { ConfigMissingCard } from "./ConfigMissingCard";
import type { SessionAuth } from "./ensureSession";
import { LaunchFailedCard } from "./LaunchFailedCard";
import { useGuestSession } from "./useGuestSession";

interface SessionGateProps {
  children: ReactNode;
}

/**
 * Renders its children once a guest session exists. Before that it shows a quiet waiting
 * state; if the app is not configured or the session cannot start, a full-page card.
 */
export function SessionGate({ children }: SessionGateProps) {
  if (!supabase.ok) return <ConfigMissingCard problems={supabase.problems} />;
  return <GuestSession auth={supabase.client.auth}>{children}</GuestSession>;
}

function GuestSession({ auth, children }: SessionGateProps & { auth: SessionAuth }) {
  const { state, retry } = useGuestSession(auth);

  if (state.status === "ready") return children;
  if (state.status === "failed")
    return <LaunchFailedCard failure={state.failure} onRetry={retry} />;
  return (
    <div role="status" className="min-h-dvh bg-(--canvas)">
      <span className="sr-only">Starting your guest session</span>
    </div>
  );
}
