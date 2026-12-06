import type { AuthError, Session } from "@supabase/supabase-js";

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

const LOCK_NAME = "playbook-guest-bootstrap";

/** Runs the check-then-create under a Web Lock so two tabs on a first visit share one guest. */
function exclusive(fn: () => Promise<Session>): Promise<Session> {
  return "locks" in navigator ? navigator.locks.request(LOCK_NAME, fn) : fn();
}

async function getOrCreateSession(auth: SessionAuth): Promise<Session> {
  const existing = await auth.getSession();
  if (existing.error) throw existing.error;
  if (existing.data.session) return existing.data.session;

  const created = await auth.signInAnonymously();
  if (created.error) throw created.error;
  if (!created.data.session) throw new NoSessionReturnedError();
  return created.data.session;
}

/**
 * Returns the guest session, creating one only when the stored lookup succeeded and found none.
 * Concurrent calls share the pending attempt, so StrictMode's second effect never creates a
 * second guest. A settled attempt is forgotten: the next call reads storage again, which finds
 * the saved session after a success and lets Retry run after a failure.
 */
export function ensureSession(auth: SessionAuth): Promise<Session> {
  const existing = pending.get(auth);
  if (existing) return existing;

  const attempt = exclusive(() => getOrCreateSession(auth));
  pending.set(auth, attempt);
  const forget = () => {
    pending.delete(auth);
  };
  attempt.then(forget, forget);
  return attempt;
}
