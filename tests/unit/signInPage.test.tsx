import {
  AuthApiError,
  AuthRetryableFetchError,
  type AuthError,
  type Session,
} from "@supabase/supabase-js";
import { fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { launchFailureCopy } from "../../src/features/auth/launchFailure";

type AuthResult = { data: { session: Session | null }; error: AuthError | null };

const RAW = "raw server message that must not be rendered";
const session = { access_token: "token", user: { id: "guest-2" } } as Session;
const ok = (s: Session | null): AuthResult => ({ data: { session: s }, error: null });
const refused = (error: AuthError): AuthResult => ({ data: { session: null }, error });

const auth = vi.hoisted(() => ({
  getSession: vi.fn<() => Promise<AuthResult>>(),
  signInAnonymously: vi.fn<() => Promise<AuthResult>>(),
}));

vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: { auth } } }));

const { SignInPage } = await import("../../src/features/auth/SignInPage");
const { isSessionEnded, markSessionEnded } = await import("../../src/features/auth/sessionMark");

function renderSignIn() {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={["/sign-in"]}>
        <Routes>
          <Route path="/" element={<p>Board page</p>} />
          <Route path="/sign-in" element={<SignInPage />} />
        </Routes>
      </MemoryRouter>
    </StrictMode>,
  );
}

const start = () => screen.getByRole("button", { name: /Continue as guest|Retry/ });

beforeEach(() => {
  localStorage.clear();
  auth.getSession.mockResolvedValue(ok(null));
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  auth.getSession.mockReset();
  auth.signInAnonymously.mockReset();
});

describe("SignInPage", () => {
  it("starts no guest on arrival, and says only what is true of a guest board", async () => {
    renderSignIn();

    expect(
      await screen.findByRole("heading", { level: 1, name: "Sign in to Playbook" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Start with a private guest board.")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/email|row-level|anonymous/i);
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it("sends a live session to the board", async () => {
    auth.getSession.mockResolvedValue(ok(session));

    renderSignIn();

    expect(await screen.findByText("Board page")).toBeInTheDocument();
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it("creates the new guest with one action, clears the mark and opens the board", async () => {
    markSessionEnded();
    auth.signInAnonymously.mockResolvedValue(ok(session));
    renderSignIn();
    await screen.findByRole("heading", { name: "Sign in to Playbook" });

    fireEvent.click(start());

    expect(await screen.findByText("Board page")).toBeInTheDocument();
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);
    expect(isSessionEnded()).toBe(false);
  });

  it("shows it is working and ignores more presses until it is done", async () => {
    let answer!: (result: AuthResult) => void;
    auth.signInAnonymously.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderSignIn();
    await screen.findByRole("heading", { name: "Sign in to Playbook" });

    fireEvent.click(start());
    fireEvent.click(start());

    expect(await screen.findByRole("status")).toHaveTextContent("Starting your guest session");
    expect(start()).toHaveAttribute("aria-disabled", "true");
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(1);

    answer(ok(session));
    expect(await screen.findByText("Board page")).toBeInTheDocument();
  });

  it("says when anonymous sign-ins are turned off, and Retry tries again", async () => {
    markSessionEnded();
    auth.signInAnonymously
      .mockResolvedValueOnce(refused(new AuthApiError(RAW, 422, "anonymous_provider_disabled")))
      .mockResolvedValue(ok(session));
    renderSignIn();
    await screen.findByRole("heading", { name: "Sign in to Playbook" });

    fireEvent.click(start());

    expect(await screen.findByRole("alert")).toHaveTextContent(launchFailureCopy.disabled);
    expect(document.body).not.toHaveTextContent(RAW);
    expect(isSessionEnded()).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Board page")).toBeInTheDocument();
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(2);
  });

  it("says when the browser is offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    auth.signInAnonymously.mockResolvedValue(
      refused(new AuthRetryableFetchError("Failed to fetch", 0)),
    );
    renderSignIn();
    await screen.findByRole("heading", { name: "Sign in to Playbook" });

    fireEvent.click(start());

    expect(await screen.findByRole("alert")).toHaveTextContent(launchFailureCopy.offline);
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("says when the server fails, and Retry recovers", async () => {
    auth.signInAnonymously
      .mockResolvedValueOnce(refused(new AuthRetryableFetchError(RAW, 500)))
      .mockResolvedValue(ok(session));
    renderSignIn();
    await screen.findByRole("heading", { name: "Sign in to Playbook" });

    fireEvent.click(start());

    expect(await screen.findByRole("alert")).toHaveTextContent(launchFailureCopy.unavailable);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Board page")).toBeInTheDocument();
  });
});
