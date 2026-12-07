import type { AuthError, Session } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { endGuestSession, releaseWrites } from "../../src/features/auth/endSession";
import {
  ensureSession,
  resumeSession,
  type SessionAuth,
} from "../../src/features/auth/ensureSession";
import { isSessionEnded, markSessionEnded } from "../../src/features/auth/sessionMark";
import { createQueryClient } from "../../src/lib/queryClient";

type AuthResult = { data: { session: Session | null }; error: AuthError | null };

/** One browser's localStorage, shared by every tab's client. */
function makeBrowser() {
  const store: { session: Session | null } = { session: null };
  let created = 0;
  const signIns = vi.fn();
  const tab = (): SessionAuth => ({
    getSession: (): Promise<AuthResult> =>
      Promise.resolve({ data: { session: store.session }, error: null }),
    signInAnonymously: async (): Promise<AuthResult> => {
      signIns();
      await new Promise((resolve) => setTimeout(resolve, 5));
      created += 1;
      store.session = { user: { id: `guest-${String(created)}` } } as Session;
      return { data: { session: store.session }, error: null };
    },
  });
  return { store, tab, signIns };
}

type LockCallback = () => Promise<unknown>;

function installLocks(value: unknown) {
  Object.defineProperty(navigator, "locks", { configurable: true, value });
}

/** Serialises callbacks per lock name, like the Web Locks API across tabs. */
function installFakeLocks() {
  const tails = new Map<string, Promise<unknown>>();
  const request = vi.fn((name: string, _options: LockOptions, callback: LockCallback) => {
    const run = (tails.get(name) ?? Promise.resolve()).then(callback);
    tails.set(
      name,
      run.catch(() => undefined),
    );
    return run;
  });
  installLocks({ request });
  return request;
}

/** A lock that is never granted, as when another tab hangs while holding it. */
function installHeldLock() {
  installLocks({
    request: (_name: string, options: LockOptions) =>
      new Promise((_resolve, reject) => {
        const { signal } = options;
        signal?.addEventListener("abort", () => {
          reject(signal.reason as Error);
        });
      }),
  });
}

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "locks");
});

describe("ensureSession", () => {
  it("lets two tabs on a first visit share one guest when Web Locks exist", async () => {
    const request = installFakeLocks();
    const browser = makeBrowser();

    const [a, b] = await Promise.all([ensureSession(browser.tab()), ensureSession(browser.tab())]);

    expect(browser.signIns).toHaveBeenCalledTimes(1);
    expect(a.user.id).toBe("guest-1");
    expect(b.user.id).toBe("guest-1");
    expect(request).toHaveBeenCalledWith(
      "playbook-guest-bootstrap",
      { signal: expect.any(AbortSignal) as unknown },
      expect.any(Function),
    );
  });

  it("runs without the lock when the browser refuses it", async () => {
    installLocks({
      request: () => Promise.reject(new DOMException("The request was denied.", "SecurityError")),
    });
    const browser = makeBrowser();

    const session = await ensureSession(browser.tab());

    expect(session.user.id).toBe("guest-1");
    expect(browser.signIns).toHaveBeenCalledTimes(1);
  });

  it("runs without the lock when navigator.locks has no request method", async () => {
    installLocks(undefined);
    const browser = makeBrowser();

    expect((await ensureSession(browser.tab())).user.id).toBe("guest-1");
  });

  it("does not retry without the lock when the attempt inside it fails", async () => {
    installFakeLocks();
    const failure = new Error("sign-in failed");
    const signInAnonymously = vi.fn(() => Promise.reject(failure));
    const auth: SessionAuth = {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      signInAnonymously,
    };

    await expect(ensureSession(auth)).rejects.toBe(failure);
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it("gives up waiting for the lock after 15 seconds, without signing in", async () => {
    vi.useFakeTimers();
    installHeldLock();
    const browser = makeBrowser();
    const getSession = vi.fn();
    const tab = browser.tab();
    const attempt = ensureSession({
      getSession: () => {
        getSession();
        return tab.getSession();
      },
      signInAnonymously: () => tab.signInAnonymously(),
    });
    const outcome = attempt.then(
      () => "resolved",
      (error: unknown) => (error instanceof DOMException ? error.name : "other"),
    );

    await vi.advanceTimersByTimeAsync(14_999);
    expect(getSession).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(await outcome).toMatch(/^(TimeoutError|AbortError)$/);
    expect(getSession).not.toHaveBeenCalled();
    expect(browser.signIns).not.toHaveBeenCalled();
  });

  it("still works without Web Locks", async () => {
    expect("locks" in navigator).toBe(false);
    const browser = makeBrowser();

    const session = await ensureSession(browser.tab());

    expect(session.user.id).toBe("guest-1");
    expect(browser.signIns).toHaveBeenCalledTimes(1);
  });

  it("forgets a settled attempt, so a later call reads storage again", async () => {
    const browser = makeBrowser();
    const tab = browser.tab();

    await ensureSession(tab);
    browser.store.session = null;
    const second = await ensureSession(tab);

    expect(browser.signIns).toHaveBeenCalledTimes(2);
    expect(second.user.id).toBe("guest-2");
  });

  it("shares one pending attempt between concurrent calls", async () => {
    const browser = makeBrowser();
    const tab = browser.tab();

    const [a, b] = await Promise.all([ensureSession(tab), ensureSession(tab)]);

    expect(a).toBe(b);
    expect(browser.signIns).toHaveBeenCalledTimes(1);
  });
});

describe("after a guest ends their session on purpose", () => {
  afterEach(() => {
    localStorage.clear();
  });

  it("resuming finds no session and creates none", async () => {
    const browser = makeBrowser();
    markSessionEnded();

    expect(await resumeSession(browser.tab())).toBeNull();
    expect(browser.signIns).not.toHaveBeenCalled();
    expect(isSessionEnded()).toBe(true);
  });

  it("resuming without the mark is a first visit and creates a guest", async () => {
    const browser = makeBrowser();

    expect((await resumeSession(browser.tab()))?.user.id).toBe("guest-1");
    expect(browser.signIns).toHaveBeenCalledTimes(1);
  });

  it("resuming keeps a stored session whether or not the mark is there", async () => {
    const browser = makeBrowser();
    await ensureSession(browser.tab());
    markSessionEnded();

    expect((await resumeSession(browser.tab()))?.user.id).toBe("guest-1");
    expect(browser.signIns).toHaveBeenCalledTimes(1);
  });

  it("starting from Sign in creates the new guest and clears the mark", async () => {
    const browser = makeBrowser();
    markSessionEnded();

    expect((await ensureSession(browser.tab())).user.id).toBe("guest-1");
    expect(isSessionEnded()).toBe(false);
  });

  it("starting from Sign in keeps the mark when the sign-in fails", async () => {
    markSessionEnded();
    const auth: SessionAuth = {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      signInAnonymously: () => Promise.reject(new Error("offline")),
    };

    await expect(ensureSession(auth)).rejects.toThrow();
    expect(isSessionEnded()).toBe(true);
  });

  it("a tab resuming while another ends its session waits, then sees the end", async () => {
    installFakeLocks();
    const browser = makeBrowser();
    await ensureSession(browser.tab());
    let finishSignOut!: () => void;
    const signedOut = new Promise<void>((resolve) => {
      finishSignOut = resolve;
    });
    const ending = endGuestSession(
      createQueryClient(),
      {
        signOut: async () => {
          await signedOut;
          browser.store.session = null;
          return { error: null };
        },
      },
      () => undefined,
    );
    await Promise.resolve();

    const other = resumeSession(browser.tab());
    finishSignOut();

    expect(await ending).toEqual({ ended: true });
    expect(await other).toBeNull();
    expect(browser.signIns).toHaveBeenCalledTimes(1);
    releaseWrites();
  });
});
