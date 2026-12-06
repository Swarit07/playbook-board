import type { AuthError, Session } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureSession, type SessionAuth } from "../../src/features/auth/ensureSession";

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

/** Serialises callbacks per lock name, like the Web Locks API across tabs. */
function installFakeLocks() {
  const tails = new Map<string, Promise<unknown>>();
  const request = vi.fn((name: string, callback: () => Promise<unknown>) => {
    const run = (tails.get(name) ?? Promise.resolve()).then(callback);
    tails.set(
      name,
      run.catch(() => undefined),
    );
    return run;
  });
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
  return request;
}

afterEach(() => {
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
    expect(request).toHaveBeenCalledWith("playbook-guest-bootstrap", expect.any(Function));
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
