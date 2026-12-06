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

const started = new WeakMap<SessionAuth, Promise<Session>>();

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
 * Concurrent and repeated calls share one attempt, so StrictMode's second effect and later
 * remounts never create a second guest. A failed attempt is forgotten so Retry can run again.
 */
export function ensureSession(auth: SessionAuth): Promise<Session> {
  let attempt = started.get(auth);
  if (!attempt) {
    attempt = getOrCreateSession(auth);
    started.set(auth, attempt);
    attempt.catch(() => {
      started.delete(auth);
    });
  }
  return attempt;
}
