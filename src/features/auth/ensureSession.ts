import type { AuthError, Session } from "@supabase/supabase-js";
import { clearSessionEndedMark, isSessionEnded } from "./sessionMark";

interface AuthResult {
  data: { session: Session | null };
  error: AuthError | null;
}

/** The two auth calls the bootstrap needs. `supabase.auth` satisfies it. */
export interface SessionAuth {
  getSession(): Promise<AuthResult>;
  signInAnonymously(): Promise<AuthResult>;
}

export class NoSessionReturnedError extends Error {
  constructor() {
    super("Sign-in succeeded without returning a session");
    this.name = "NoSessionReturnedError";
  }
}

const pending = new WeakMap<SessionAuth, Promise<Session>>();
const resuming = new WeakMap<SessionAuth, Promise<Session | null>>();

const LOCK_NAME = "playbook-guest-bootstrap";
const LOCK_WAIT_MS = 15_000;

function isAbort(error: unknown): boolean {
  return (
    error instanceof DOMException && (error.name === "AbortError" || error.name === "TimeoutError")
  );
}

/**
 * Runs a session change under a Web Lock shared by every tab: the check-then-create, so two tabs
 * on a first visit share one guest, and a deliberate end, so no tab reads the session between the
 * sign-out and the mark. If the browser refuses the lock, the attempt runs without it. A wait that
 * times out, or an attempt that fails inside the lock, is a failure: running again without the
 * lock could create a second guest.
 */
export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (navigator as { locks?: Partial<LockManager> }).locks;
  if (typeof locks?.request !== "function") return fn();

  let ran = false;
  const wait = new AbortController();
  const timer = setTimeout(() => {
    wait.abort(new DOMException("Timed out waiting for the session lock", "TimeoutError"));
  }, LOCK_WAIT_MS);
  return locks
    .request(LOCK_NAME, { signal: wait.signal }, () => {
      ran = true;
      clearTimeout(timer);
      return fn();
    })
    .catch((error: unknown) => {
      clearTimeout(timer);
      if (ran || isAbort(error)) throw error;
      return fn();
    });
}

async function storedSession(auth: SessionAuth): Promise<Session | null> {
  const existing = await auth.getSession();
  if (existing.error) throw existing.error;
  return existing.data.session;
}

async function createSession(auth: SessionAuth): Promise<Session> {
  const created = await auth.signInAnonymously();
  if (created.error) throw created.error;
  if (!created.data.session) throw new NoSessionReturnedError();
  return created.data.session;
}

/** For the Sign in page: the new guest's session clears the mark that sent the browser there. */
async function getOrCreateSession(auth: SessionAuth): Promise<Session> {
  const session = (await storedSession(auth)) ?? (await createSession(auth));
  clearSessionEndedMark();
  return session;
}

/** For the gate: no stored session is a first visit, unless the last guest ended on purpose. */
async function resumeOrCreateSession(auth: SessionAuth): Promise<Session | null> {
  const session = await storedSession(auth);
  if (session) return session;
  if (isSessionEnded()) return null;
  return createSession(auth);
}

/** Shares one pending attempt per client, forgotten once it settles. */
function shared<T>(
  attempts: WeakMap<SessionAuth, Promise<T>>,
  auth: SessionAuth,
  run: () => Promise<T>,
) {
  const existing = attempts.get(auth);
  if (existing) return existing;

  const attempt = exclusive(run);
  attempts.set(auth, attempt);
  const forget = () => {
    attempts.delete(auth);
  };
  attempt.then(forget, forget);
  return attempt;
}

/**
 * Returns the guest session, creating one only when the stored lookup succeeded and found none,
 * and clears the ended mark: what the Sign in page's one action does. Concurrent calls share the
 * pending attempt, so StrictMode's second effect never creates a second guest. A settled attempt
 * is forgotten: the next call reads storage again, which finds the saved session after a success
 * and lets Retry run after a failure.
 */
export function ensureSession(auth: SessionAuth): Promise<Session> {
  return shared(pending, auth, () => getOrCreateSession(auth));
}

/**
 * What the gate does: the stored session, or a new guest on a first visit. After a deliberate end
 * there is neither: it resolves to null and creates nothing, and the gate shows Sign in.
 */
export function resumeSession(auth: SessionAuth): Promise<Session | null> {
  return shared(resuming, auth, () => resumeOrCreateSession(auth));
}
