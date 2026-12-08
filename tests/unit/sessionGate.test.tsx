import {
  AuthApiError,
  AuthRetryableFetchError,
  type AuthError,
  type Session,
} from "@supabase/supabase-js";
import {
  MutationObserver,
  onlineManager,
  QueryClientProvider,
  type QueryClient,
} from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { StrictMode, useEffect, useRef, type ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showToast, useToasts } from "../../src/components/toast/toastStore";
import { taskMutationKey } from "../../src/features/board/data/mutationSupport";
import { releaseWrites } from "../../src/features/auth/endSession";
import { ENDED_MARK, markSessionEnded } from "../../src/features/auth/sessionMark";
import { sessionView } from "../../src/features/auth/sessionView";
import { createQueryClient } from "../../src/lib/queryClient";
import { guardRequests } from "../../src/lib/requestGuard";
import { queryKeys } from "../../src/lib/queryKeys";
import type { SupabaseConfigProblem } from "../../src/lib/supabase";
import { guestToken } from "./helpers/guestToken";

type AuthResult = { data: { session: Session | null }; error: AuthError | null };

const ACCESS_TOKEN = "test-access-token-do-not-render";
const RAW_MESSAGE = "raw server message that must not be rendered";
const PUBLISHABLE_KEY = "sb_publishable_config_value_do_not_render";
const SECRET_KEY = "sb_secret_config_value_do_not_render";
const NEVER_SHOWN = [ACCESS_TOKEN, RAW_MESSAGE, PUBLISHABLE_KEY, SECRET_KEY];

const session = {
  access_token: ACCESS_TOKEN,
  refresh_token: "test-refresh-token",
  user: { id: "guest-1" },
} as Session;

const ok = (s: Session | null): AuthResult => ({ data: { session: s }, error: null });
const failed = (error: AuthError): AuthResult => ({ data: { session: null }, error });

const state: { setup: unknown } = vi.hoisted(() => ({ setup: null }));

vi.mock("@supabase/supabase-js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@supabase/supabase-js")>()),
  createClient: vi.fn(() => ({})),
}));

vi.mock("../../src/lib/supabase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/supabase")>()),
  get supabase() {
    return state.setup;
  },
}));

const reloadPage = vi.hoisted(() => vi.fn());
vi.mock("../../src/features/auth/page", () => ({ reloadPage, replacePage: vi.fn() }));

const { readSupabaseConfig } = await import("../../src/lib/supabase");

const { SessionGate } = await import("../../src/features/auth/SessionGate");

type AuthListener = (event: string, session: Session | null) => void;

function makeAuth() {
  const listeners = new Set<AuthListener>();
  return {
    getSession: vi.fn<() => Promise<AuthResult>>(),
    signInAnonymously: vi.fn<() => Promise<AuthResult>>(),
    signOut: vi.fn(() => Promise.resolve({ error: null })),
    onAuthStateChange: (listener: AuthListener) => {
      listeners.add(listener);
      return {
        data: {
          subscription: {
            unsubscribe: () => {
              listeners.delete(listener);
            },
          },
        },
      };
    },
    /** What supabase-js tells every tab when the stored session changes. */
    emit: (event: string, next: Session | null) => {
      for (const listener of listeners) listener(event, next);
    },
  };
}

function withClient(auth: ReturnType<typeof makeAuth>) {
  state.setup = { ok: true, client: { auth } };
}

function useMissing(problems: SupabaseConfigProblem[]) {
  state.setup = { ok: false, problems };
}

let client: QueryClient;

/**
 * The board, shown only once its effects have run. React runs them in the same pass as the gate's
 * own (the session view's subscription among them), so a test's event then finds every listener
 * in place. A board shown at its first paint could be seen before that pass, with the view's
 * subscription not yet made, and an event then would show nothing until the pass ran.
 */
function SettledBoard() {
  const text = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (text.current) text.current.textContent = "Board ready";
  }, []);
  return <p ref={text} />;
}

function renderGate(board: ReactNode = <p>Board ready</p>) {
  client = createQueryClient();
  return render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Routes>
            <Route path="/" element={<SessionGate>{board}</SessionGate>} />
            <Route path="/sign-in" element={<p>Sign in page</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}

const consoleCalls: (() => unknown[][])[] = [];

beforeEach(() => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  for (const method of ["log", "info", "warn", "error"] as const) {
    const spy = vi.spyOn(console, method);
    consoleCalls.push(() => spy.mock.calls);
  }
});

afterEach(() => {
  try {
    const printed = consoleCalls.flatMap((calls) => calls().flat().map(String)).join("\n");
    const rendered = document.body.innerHTML;
    for (const value of NEVER_SHOWN) {
      expect(printed).not.toContain(value);
      expect(rendered).not.toContain(value);
    }
  } finally {
    localStorage.clear();
    releaseWrites();
    reloadPage.mockReset();
    consoleCalls.length = 0;
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    Reflect.deleteProperty(navigator, "locks");
  }
});

describe("SessionGate with a configured client", () => {
  it("keeps an existing session and never signs in", async () => {
    const auth = makeAuth();
    auth.getSession.mockResolvedValue(ok(session));
    withClient(auth);

    renderGate();

    expect(await screen.findByText("Board ready")).toBeInTheDocument();
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it("shows a quiet waiting state while the session starts", () => {
    const auth = makeAuth();
    auth.getSession.mockReturnValue(new Promise(() => undefined));
    withClient(auth);

    renderGate();

    expect(screen.getByRole("status")).toHaveTextContent("Starting your guest session");
    expect(screen.queryByText("Board ready")).not.toBeInTheDocument();
  });

  it("signs in exactly once under StrictMode when there is no session", async () => {
    const auth = makeAuth();
    auth.getSession.mockResolvedValue(ok(null));
    auth.signInAnonymously.mockResolvedValue(ok(session));
    withClient(auth);

    renderGate();

    expect(await screen.findByText("Board ready")).toBeInTheDocument();
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it("does not sign in again after a remount", async () => {
    const auth = makeAuth();
    auth.getSession.mockResolvedValueOnce(ok(null)).mockResolvedValue(ok(session));
    auth.signInAnonymously.mockResolvedValue(ok(session));
    withClient(auth);

    const first = renderGate();
    expect(await screen.findByText("Board ready")).toBeInTheDocument();
    first.unmount();

    renderGate();
    expect(await screen.findByText("Board ready")).toBeInTheDocument();
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it("treats a getSession error as a launch failure and never signs in", async () => {
    const auth = makeAuth();
    auth.getSession.mockResolvedValue(failed(new AuthRetryableFetchError(RAW_MESSAGE, 0)));
    withClient(auth);

    renderGate();

    expect(await screen.findByRole("alert")).toHaveTextContent("You appear to be offline");
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it("treats a rejected getSession as a launch failure and never signs in", async () => {
    const auth = makeAuth();
    auth.getSession.mockRejectedValue(new Error(RAW_MESSAGE));
    withClient(auth);

    renderGate();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Playbook could not start");
    expect(alert).not.toHaveTextContent(RAW_MESSAGE);
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it("shows the offline card, and Retry makes one attempt per press", async () => {
    const auth = makeAuth();
    auth.getSession.mockResolvedValue(ok(null));
    auth.signInAnonymously
      .mockResolvedValueOnce(failed(new AuthRetryableFetchError(RAW_MESSAGE, 0)))
      .mockResolvedValueOnce(failed(new AuthRetryableFetchError(RAW_MESSAGE, 0)))
      .mockResolvedValueOnce(ok(session));
    withClient(auth);

    renderGate();

    expect(await screen.findByRole("alert")).toHaveTextContent("You appear to be offline");
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You appear to be offline");
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Board ready")).toBeInTheDocument();
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(3);
  });

  it("shows a human reason when the sign-in is rejected, never the raw message", async () => {
    const auth = makeAuth();
    auth.getSession.mockResolvedValue(ok(null));
    auth.signInAnonymously.mockResolvedValue(
      failed(new AuthApiError(RAW_MESSAGE, 422, "anonymous_provider_disabled")),
    );
    withClient(auth);

    renderGate();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Guest sign-in is turned off");
    expect(alert).not.toHaveTextContent(RAW_MESSAGE);
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("shows the failure card, without signing in, when the lock wait times out", async () => {
    const auth = makeAuth();
    withClient(auth);
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: {
        request: () => Promise.reject(new DOMException("Lock wait timed out", "TimeoutError")),
      },
    });

    renderGate();

    expect(await screen.findByRole("alert")).toHaveTextContent("Playbook could not start");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(auth.getSession).not.toHaveBeenCalled();
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it("shows the rate-limit reason", async () => {
    const auth = makeAuth();
    auth.getSession.mockResolvedValue(ok(null));
    auth.signInAnonymously.mockResolvedValue(
      failed(new AuthApiError(RAW_MESSAGE, 429, "over_request_rate_limit")),
    );
    withClient(auth);

    renderGate();

    expect(await screen.findByRole("alert")).toHaveTextContent("Too many guest sessions");
  });
});

describe("SessionGate after a guest ends a session", () => {
  const otherGuest = { ...session, user: { id: "guest-2" } } as Session;

  async function liveBoard() {
    const auth = makeAuth();
    auth.getSession.mockResolvedValue(ok(session));
    withClient(auth);
    renderGate(<SettledBoard />);
    expect(await screen.findByText("Board ready")).toBeInTheDocument();
    return auth;
  }

  /** A write that never answers, so it is still saving when the tab is told to stop. */
  function stillSaving() {
    const sent: string[] = [];
    new MutationObserver(client, {
      mutationKey: [...taskMutationKey, "test"],
      mutationFn: () => {
        sent.push("sent");
        return new Promise(() => undefined);
      },
    })
      .mutate()
      .catch(() => undefined);
    return sent;
  }

  function otherTabMarks() {
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: ENDED_MARK, newValue: "1" }));
    });
  }

  it("goes to Sign in, creating no guest, when the last one ended on purpose", async () => {
    const auth = makeAuth();
    auth.getSession.mockResolvedValue(ok(null));
    withClient(auth);
    markSessionEnded();

    renderGate();

    expect(await screen.findByText("Sign in page")).toBeInTheDocument();
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it("shows only a status while this tab ends its session", async () => {
    await liveBoard();

    act(() => {
      sessionView(client).set({ kind: "ending" });
    });

    expect(screen.getByRole("status")).toHaveTextContent("Ending your guest session");
    expect(screen.queryByText("Board ready")).not.toBeInTheDocument();
  });

  it("leaves the board, stops writing and forgets it when another tab ends the session", async () => {
    await liveBoard();
    client.setQueryData(queryKeys.tasks(), [{ id: "task", title: "old board" }]);

    otherTabMarks();

    const card = screen.getByRole("alert");
    expect(card).toHaveTextContent("Guest session ended");
    expect(card).toHaveTextContent("This guest session was ended in another tab.");
    expect(card).not.toHaveTextContent("not saved");
    expect(screen.queryByText("Board ready")).not.toBeInTheDocument();
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(onlineManager.isOnline()).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it("says so when a write of this tab was still saving, and never sends anything after", async () => {
    await liveBoard();
    const held = new MutationObserver(client, {
      mutationKey: [...taskMutationKey, "held"],
      mutationFn: () => new Promise(() => undefined),
    });
    held.mutate().catch(() => undefined);
    const queued = stillSaving();

    otherTabMarks();
    window.dispatchEvent(new Event("online"));
    await client.resumePausedMutations();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Changes still saving in this tab may not have been saved.",
    );
    expect(client.getMutationCache().getAll()).toEqual([]);
    expect(queued).toEqual([]);
  });

  it("lets a write already sending fail quietly once the tab has left", async () => {
    await liveBoard();
    const toasts = renderHook(() => useToasts()).result;
    let fail!: (error: Error) => void;
    new MutationObserver(client, {
      mutationKey: [...taskMutationKey, "sending"],
      mutationFn: () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
      onError: () => {
        client.setQueryData(queryKeys.tasks(), [{ id: "task", title: "old board" }]);
        showToast({
          tone: "error",
          message: "Could not save the change.",
          action: { label: "Retry", onAction: () => undefined },
        });
      },
    })
      .mutate()
      .catch(() => undefined);
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    otherTabMarks();
    await act(async () => {
      fail(new Error("refused"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Changes still saving in this tab may not have been saved.",
    );
    expect(toasts.current).toEqual([]);
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(client.isMutating()).toBe(0);
  });

  it("names no other tab when the stored guest changed without an end", async () => {
    const auth = await liveBoard();

    act(() => {
      auth.emit("SIGNED_IN", otherGuest);
    });

    const card = screen.getByRole("alert");
    expect(card).toHaveTextContent("Guest session changed");
    expect(card).toHaveTextContent("This tab is no longer on the current guest session.");
    expect(card).not.toHaveTextContent("another tab");
    expect(screen.queryByText("Board ready")).not.toBeInTheDocument();
  });

  it("keeps the board for its own guest's events and for a sign-out alone", async () => {
    const auth = await liveBoard();

    act(() => {
      auth.emit("TOKEN_REFRESHED", session);
      auth.emit("SIGNED_OUT", null);
    });

    expect(screen.getByText("Board ready")).toBeInTheDocument();
    expect(onlineManager.isOnline()).toBe(true);
  });

  it("checks again when Back restores the page from the browser's cache", async () => {
    const auth = await liveBoard();
    auth.getSession.mockResolvedValue(ok(otherGuest));

    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      await Promise.resolve();
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Guest session changed");
  });

  const restore = () =>
    act(async () => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

  it("treats a restored page as ended when the mark is there and no session is", async () => {
    const auth = await liveBoard();
    markSessionEnded();
    auth.getSession.mockResolvedValue(ok(null));

    await restore();

    expect(screen.getByRole("alert")).toHaveTextContent("Guest session ended");
  });

  it("keeps a restored page whose own guest is still stored beside a stale mark", async () => {
    await liveBoard();
    markSessionEnded();

    await restore();

    expect(screen.getByText("Board ready")).toBeInTheDocument();
  });

  /** The gate's own read finds the guest; every read after it finds `later`. */
  function endsAfterTheGateRead(later: () => AuthResult) {
    const auth = makeAuth();
    let reads = 0;
    auth.getSession.mockImplementation(() => {
      reads += 1;
      return Promise.resolve(reads === 1 ? ok(session) : later());
    });
    withClient(auth);
    return auth;
  }

  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

  it("leaves at mount when the session ended between the gate's read and the board", async () => {
    endsAfterTheGateRead(() => {
      // The other tab signs out and writes the mark; this tab is not told by any event.
      markSessionEnded();
      return ok(null);
    });

    renderGate();
    await settle();

    expect(screen.getByRole("alert")).toHaveTextContent("Guest session ended");
    expect(screen.queryByText("Board ready")).not.toBeInTheDocument();
  });

  it("leaves at mount when another guest is stored by the time the board mounts", async () => {
    endsAfterTheGateRead(() => ok(otherGuest));

    renderGate();
    await settle();

    expect(screen.getByRole("alert")).toHaveTextContent("Guest session changed");
  });

  it("keeps the board at mount when no session is stored but nothing was ended", async () => {
    endsAfterTheGateRead(() => ok(null));

    renderGate();
    await settle();

    expect(screen.getByText("Board ready")).toBeInTheDocument();
  });

  it("hears a mark written while the mount check is still reading", async () => {
    const auth = makeAuth();
    let reads = 0;
    auth.getSession.mockImplementation(() => {
      reads += 1;
      return reads === 1 ? Promise.resolve(ok(session)) : new Promise(() => undefined);
    });
    withClient(auth);
    // Seen only once its effects ran, so the view's subscription is in place for the mark.
    renderGate(<SettledBoard />);
    expect(await screen.findByText("Board ready")).toBeInTheDocument();

    otherTabMarks();

    expect(screen.getByRole("alert")).toHaveTextContent("Guest session ended");
  });
});

describe("SessionGate when the request guard refuses", () => {
  const ORIGIN = "https://ref.supabase.co";
  const guestTwo = { ...session, user: { id: "guest-2" } } as Session;

  async function liveBoard() {
    const auth = makeAuth();
    auth.getSession.mockResolvedValue(ok(session));
    withClient(auth);
    renderGate(<SettledBoard />);
    expect(await screen.findByText("Board ready")).toBeInTheDocument();
    return auth;
  }

  /** A data request as `user` (or with the publishable key alone), through the real guard. */
  const request = (user: string | null) =>
    act(async () => {
      const authorization = `Bearer ${user ? guestToken(user) : "sb_publishable_test"}`;
      return guardRequests(ORIGIN)(`${ORIGIN}/rest/v1/tasks`, {
        headers: { Authorization: authorization },
      });
    });

  /** A write that is sending, whose failure would roll back and show a toast with Retry. */
  function sendingWrite() {
    let fail!: (error: Error) => void;
    new MutationObserver(client, {
      mutationKey: [...taskMutationKey, "sending"],
      mutationFn: () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
      onError: () => {
        client.setQueryData(queryKeys.tasks(), [{ id: "task", title: "old board" }]);
        showToast({ tone: "error", message: "Could not save the change." });
      },
    })
      .mutate()
      .catch(() => undefined);
    return (error: Error) => {
      fail(error);
    };
  }

  it("leaves for another guest's request, before the refused write's own steps can run", async () => {
    await liveBoard();
    const toasts = renderHook(() => useToasts()).result;
    const failWrite = sendingWrite();
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    const response = await request("guest-2");
    await act(async () => {
      failWrite(new Error("refused"));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(response.status).toBe(401);
    const card = screen.getByRole("alert");
    expect(card).toHaveTextContent("Guest session changed");
    expect(card).toHaveTextContent("Changes still saving in this tab may not have been saved.");
    expect(toasts.current).toEqual([]);
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it("hears a refusal of a request the board sends as it mounts", async () => {
    // A child's effects run before its parent's: the watch must listen before the board's first
    // request, or that request's refusal would go unheard.
    function BoardSendingAtMount() {
      useEffect(() => {
        void guardRequests(ORIGIN)(`${ORIGIN}/rest/v1/tasks`, {
          headers: { Authorization: `Bearer ${guestToken("guest-2")}` },
        });
      }, []);
      return <p>Board ready</p>;
    }
    const auth = makeAuth();
    auth.getSession.mockResolvedValue(ok(session));
    withClient(auth);

    renderGate(<BoardSendingAtMount />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Guest session changed");
  });

  it("stops hearing refusals once the board is gone", async () => {
    await liveBoard();
    client.setQueryData(queryKeys.members(), []);
    cleanup();

    await request("guest-2");

    expect(sessionView(client).get()).toEqual({ kind: "live" });
    expect(client.getQueryData(queryKeys.members())).toEqual([]);
  });

  it("leaves as ended for a request with no guest once the mark is there", async () => {
    await liveBoard();
    markSessionEnded();

    await request(null);

    expect(screen.getByRole("alert")).toHaveTextContent("Guest session ended");
  });

  it("keeps the board for a request with no guest when nothing was ended", async () => {
    await liveBoard();

    const response = await request(null);

    expect(response.status).toBe(401);
    expect(screen.getByText("Board ready")).toBeInTheDocument();
  });

  it("sends its own guest's requests and stays", async () => {
    const network = vi.fn(() => Promise.resolve(new Response("[]")));
    vi.stubGlobal("fetch", network);
    await liveBoard();

    await request("guest-1");

    expect(network).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Board ready")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("shows the changed card, mounting nothing, when the page already showed another guest", async () => {
    // The page's guest is claimed once per document: guest-1, by this file's first board.
    const first = await liveBoard();
    expect(first.getSession).toHaveBeenCalled();
    cleanup();
    const auth = makeAuth();
    auth.getSession.mockResolvedValue(ok(guestTwo));
    withClient(auth);

    renderGate();

    expect(await screen.findByRole("alert")).toHaveTextContent("Guest session changed");
    expect(screen.queryByText("Board ready")).not.toBeInTheDocument();
  });
});

describe("SessionGate without configuration", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://ref.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", SECRET_KEY);
  });

  it.each(["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"] as const)(
    "names %s and points to .env.example",
    (name) => {
      useMissing([{ name, reason: "missing" }]);

      renderGate();

      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent("Playbook is not configured");
      expect(alert).toHaveTextContent(`${name} is missing`);
      expect(alert).toHaveTextContent(".env.example");
      expect(screen.queryByText("Board ready")).not.toBeInTheDocument();
    },
  );

  it.each([
    [
      "a secret key",
      { VITE_SUPABASE_URL: "https://ref.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: SECRET_KEY },
    ],
    [
      "an http URL for a remote host",
      {
        VITE_SUPABASE_URL: "http://ref.supabase.co",
        VITE_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
      },
    ],
  ])("explains %s without showing the configured key", (_label, env) => {
    const config = readSupabaseConfig(env);
    expect(config.ok).toBe(false);
    state.setup = config;

    renderGate();

    expect(screen.getByRole("alert")).toHaveTextContent("Playbook is not configured");
  });

  it("says a publishable key is required", () => {
    useMissing([{ name: "VITE_SUPABASE_PUBLISHABLE_KEY", reason: "not_publishable" }]);

    renderGate();

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "VITE_SUPABASE_PUBLISHABLE_KEY must be the publishable key (sb_publishable_…)",
    );
    expect(alert).toHaveTextContent("Never use a secret key");
  });

  it("says when the URL is not valid", () => {
    useMissing([{ name: "VITE_SUPABASE_URL", reason: "invalid" }]);

    renderGate();

    expect(screen.getByRole("alert")).toHaveTextContent(
      "VITE_SUPABASE_URL is not a valid https URL",
    );
  });
});
