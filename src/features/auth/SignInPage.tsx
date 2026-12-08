import { useEffect, useId, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { ARRIVAL } from "../../app/arrival";
import { LogoIcon } from "../../components/icons";
import "../../components/rim.css";
import { supabase } from "../../lib/supabase";
import { ConfigMissingCard } from "./ConfigMissingCard";
import { ensureSession, type SessionAuth } from "./ensureSession";
import { classifyLaunchFailure, launchFailureCopy, type LaunchFailure } from "./launchFailure";

type SignInState =
  | { status: "checking" }
  | { status: "live" }
  | { status: "idle" }
  | { status: "working" }
  | { status: "failed"; failure: LaunchFailure };

/**
 * Reached after a guest ends their session (D13). One action starts a new guest and opens its
 * empty board. Arriving here never creates a guest, and a live session goes straight to the board.
 */
export function SignInPage() {
  if (!supabase.ok) return <ConfigMissingCard problems={supabase.problems} />;
  return <SignIn auth={supabase.client.auth} />;
}

function SignIn({ auth }: { auth: SessionAuth }) {
  const navigate = useNavigate();
  const titleId = useId();
  const [state, setState] = useState<SignInState>({ status: "checking" });

  useEffect(() => {
    let current = true;
    auth.getSession().then(
      ({ data }) => {
        if (current) setState({ status: data.session ? "live" : "idle" });
      },
      () => {
        if (current) setState({ status: "idle" });
      },
    );
    return () => {
      current = false;
    };
  }, [auth]);

  const start = () => {
    if (state.status === "working") return;
    setState({ status: "working" });
    ensureSession(auth).then(
      () => {
        // The board's chrome takes focus on arrival, so the new page is announced.
        void navigate("/", { replace: true, state: ARRIVAL });
      },
      (error: unknown) => {
        setState({ status: "failed", failure: classifyLaunchFailure(error, navigator.onLine) });
      },
    );
  };

  if (state.status === "live") return <Navigate to="/" replace />;
  if (state.status === "checking") return <div role="status" className="min-h-dvh" />;

  const working = state.status === "working";
  return (
    <div className="relative z-10 flex min-h-dvh flex-col items-center px-5 pb-14 text-fg-1">
      <title>Sign in · Playbook</title>
      <header className="flex h-14 w-full max-w-(--signin-header-width) items-center gap-2">
        <LogoIcon width="18" height="18" className="flex-none" />
        <span className="text-body font-(--weight-semibold)">Playbook</span>
        <span className="ml-auto rounded-control-sm px-2 py-0.75 text-meta text-fg-2 shadow-(--filter-ring)">
          Demo
        </span>
      </header>
      <main id="main" tabIndex={-1} className="mt-[16vh] flex w-full max-w-100 outline-none">
        <section
          aria-labelledby={titleId}
          className="rim-sweep flex w-full flex-col gap-4 rounded-(--radius-signin) bg-(--float-fallback) p-(--signin-padding) shadow-(--shadow-signin) supports-backdrop-filter:bg-(--signin-surface) supports-backdrop-filter:backdrop-filter-(--float-backdrop)"
        >
          <div className="flex flex-col gap-1.5">
            <h1
              id={titleId}
              className="m-0 text-(length:--text-signin-title) leading-(--leading-signin-title) font-(--weight-semibold) tracking-(--tracking-signin-title)"
            >
              Sign in to Playbook
            </h1>
            <p className="m-0 text-body leading-normal text-fg-2">
              Start with a private guest board.
            </p>
          </div>
          {state.status === "failed" && (
            <p role="alert" className="m-0 text-body leading-normal text-fg-2">
              {launchFailureCopy[state.failure]}
            </p>
          )}
          <button
            type="button"
            onClick={start}
            aria-disabled={working || undefined}
            className="touch-target flex h-10.5 cursor-pointer items-center justify-center gap-2 rounded-(--radius-signin-button) border-0 bg-(--accent) px-4 text-body font-(--weight-semibold) text-(--accent-ink) transition-transform duration-(--duration-press) ease-(--ease-out) outline-offset-(--focus-ring-offset) focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-(--focus-ring-color) active:scale-(--press-scale) aria-disabled:cursor-default aria-disabled:opacity-(--disabled-opacity)"
          >
            {state.status === "failed" ? "Retry" : "Continue as guest"}
            <ArrowIcon />
          </button>
          <p role="status" className="sr-only">
            {working ? "Starting your guest session" : ""}
          </p>
        </section>
      </main>
    </div>
  );
}

function ArrowIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
