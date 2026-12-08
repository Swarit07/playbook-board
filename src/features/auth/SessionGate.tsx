import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Navigate } from "react-router";
import { isPageUser } from "../../lib/requestGuard";
import { supabase } from "../../lib/supabase";
import { ConfigMissingCard } from "./ConfigMissingCard";
import type { EndAuth } from "./endSession";
import type { SessionAuth } from "./ensureSession";
import { GuestSessionContext } from "./guestContext";
import { LaunchFailedCard } from "./LaunchFailedCard";
import { EndingCard, SessionLeftCard } from "./SessionCards";
import { useSessionView } from "./sessionView";
import { useGuestSession } from "./useGuestSession";
import { useSessionWatch, type WatchAuth } from "./useSessionWatch";

/** Every auth call the gate and the controls inside it make. `supabase.auth` satisfies it. */
type GateAuth = SessionAuth & EndAuth & WatchAuth;

interface SessionGateProps {
  children: ReactNode;
  /** Shown while the session starts. Defaults to an empty page with a polite status. */
  waiting?: ReactNode;
}

/**
 * Renders its children once a guest session exists. Before that it shows a quiet waiting
 * state; if the app is not configured or the session cannot start, a full-page card. After a
 * deliberate end, with no session stored, it sends the browser to Sign in instead of creating one.
 */
export function SessionGate({ children, waiting }: SessionGateProps) {
  if (!supabase.ok) return <ConfigMissingCard problems={supabase.problems} />;
  return (
    <GuestSession auth={supabase.client.auth} waiting={waiting}>
      {children}
    </GuestSession>
  );
}

function GuestSession({ auth, children, waiting }: SessionGateProps & { auth: GateAuth }) {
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

  if (state.status === "ready") {
    return (
      <LiveSession auth={auth} userId={state.session.user.id}>
        {children}
      </LiveSession>
    );
  }
  if (state.status === "ended") return <Navigate to="/sign-in" replace />;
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

interface LiveSessionProps {
  auth: GateAuth;
  userId: string;
  children: ReactNode;
}

/** The app, until this tab ends its session or its browser moves to another guest. */
function LiveSession({ auth, userId, children }: LiveSessionProps) {
  useSessionWatch(auth, userId);
  const view = useSessionView();
  const guest = useMemo(() => ({ auth, userId }), [auth, userId]);

  // This page already showed another guest, so the guard would refuse every request of this one.
  if (!isPageUser(userId)) return <SessionLeftCard reason="switched" lost={false} />;
  if (view.kind === "ending") return <EndingCard />;
  if (view.kind === "left") return <SessionLeftCard reason={view.reason} lost={view.lost} />;
  return <GuestSessionContext value={guest}>{children}</GuestSessionContext>;
}
