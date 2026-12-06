import {
  AuthApiError,
  AuthRetryableFetchError,
  type AuthError,
  type Session,
} from "@supabase/supabase-js";
import { fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseConfigProblem } from "../../src/lib/supabase";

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

const { readSupabaseConfig } = await import("../../src/lib/supabase");

const { SessionGate } = await import("../../src/features/auth/SessionGate");

function makeAuth() {
  return {
    getSession: vi.fn<() => Promise<AuthResult>>(),
    signInAnonymously: vi.fn<() => Promise<AuthResult>>(),
  };
}

function useClient(auth: ReturnType<typeof makeAuth>) {
  state.setup = { ok: true, client: { auth } };
}

function useMissing(problems: SupabaseConfigProblem[]) {
  state.setup = { ok: false, problems };
}

function renderGate() {
  return render(
    <StrictMode>
      <SessionGate>
        <p>Board ready</p>
      </SessionGate>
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
    useClient(auth);

    renderGate();

    expect(await screen.findByText("Board ready")).toBeInTheDocument();
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it("shows a quiet waiting state while the session starts", () => {
    const auth = makeAuth();
    auth.getSession.mockReturnValue(new Promise(() => undefined));
    useClient(auth);

    renderGate();

    expect(screen.getByRole("status")).toHaveTextContent("Starting your guest session");
    expect(screen.queryByText("Board ready")).not.toBeInTheDocument();
  });

  it("signs in exactly once under StrictMode when there is no session", async () => {
    const auth = makeAuth();
    auth.getSession.mockResolvedValue(ok(null));
    auth.signInAnonymously.mockResolvedValue(ok(session));
    useClient(auth);

    renderGate();

    expect(await screen.findByText("Board ready")).toBeInTheDocument();
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it("does not sign in again after a remount", async () => {
    const auth = makeAuth();
    auth.getSession.mockResolvedValueOnce(ok(null)).mockResolvedValue(ok(session));
    auth.signInAnonymously.mockResolvedValue(ok(session));
    useClient(auth);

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
    useClient(auth);

    renderGate();

    expect(await screen.findByRole("alert")).toHaveTextContent("You appear to be offline");
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it("treats a rejected getSession as a launch failure and never signs in", async () => {
    const auth = makeAuth();
    auth.getSession.mockRejectedValue(new Error(RAW_MESSAGE));
    useClient(auth);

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
    useClient(auth);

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
    useClient(auth);

    renderGate();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Guest sign-in is turned off");
    expect(alert).not.toHaveTextContent(RAW_MESSAGE);
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("shows the failure card, without signing in, when the lock wait times out", async () => {
    const auth = makeAuth();
    useClient(auth);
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
    useClient(auth);

    renderGate();

    expect(await screen.findByRole("alert")).toHaveTextContent("Too many guest sessions");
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
