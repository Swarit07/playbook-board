import { test as base, expect, type Route } from "@playwright/test";
import { TABLES, TasksBackend } from "./tasksBackend.ts";

/** The fake backend the e2e build points at. Reserved test domain: it never resolves. */
export const AUTH_ORIGIN = "https://playbook-e2e.test";
/** Where supabase-js keeps the session: sb-<first label of the host>-auth-token. */
export const STORAGE_KEY = "sb-playbook-e2e-auth-token";

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Fake refresh tokens name their guest, so a refresh can answer for the same one. */
const REFRESH_PREFIX = ["e2e", "fake", "refresh", ""].join("-");

/** A week: far past any test, so supabase-js never tries to refresh it. */
const LIFETIME_S = 7 * 24 * 60 * 60;

/**
 * An unsigned, JWT-shaped token assembled at run time. Not a credential: its payload says it is an
 * end-to-end fixture, and its "signature" is plain text that nothing verifies. `now` is in seconds,
 * so a test whose page runs on a fake clock can issue tokens for that clock.
 */
function fakeAccessToken(userId: string, lifetime = LIFETIME_S, now = Date.now() / 1000): string {
  now = Math.floor(now);
  const header = base64url({ alg: "none", typ: "JWT" });
  const payload = base64url({
    fixture: "playbook e2e fake guest token, not a credential",
    sub: userId,
    role: "authenticated",
    is_anonymous: true,
    iat: now,
    exp: now + lifetime,
  });
  return [header, payload, "not-signed"].join(".");
}

/** A session as the fake Auth issues it, and as supabase-js stores it under `STORAGE_KEY`. */
export function fakeSession(userId: string, lifetime = LIFETIME_S, now = Date.now() / 1000) {
  return {
    access_token: fakeAccessToken(userId, lifetime, now),
    token_type: "bearer",
    expires_in: lifetime,
    expires_at: Math.floor(now) + lifetime,
    refresh_token: `${REFRESH_PREFIX}${userId}`,
    user: {
      id: userId,
      aud: "authenticated",
      role: "authenticated",
      is_anonymous: true,
      app_metadata: {},
      user_metadata: {},
      created_at: new Date().toISOString(),
    },
  };
}

/** The guest a bearer token names, or null for anything else (such as the publishable key). */
export function guestOfToken(authorization: string | undefined): string | null {
  const payload = authorization?.replace(/^Bearer /, "").split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as { sub?: unknown };
    return typeof claims.sub === "string" ? claims.sub : null;
  } catch {
    return null;
  }
}

type SignupReply = "session" | "disabled" | "error";

/** How a token refresh is answered: a new token for the same guest, or rejected as unknown. */
type RefreshReply = "session" | "rejected";

export interface AuthBackend {
  /** Anonymous sign-ins answered so far. */
  signups: number;
  /** How the next sign-ups are answered. */
  reply: SignupReply;
  /** The guest of each sign-out, read from the token it carried. */
  logouts: string[];
  /** Seconds the sessions issued from now on last. */
  lifetime: number;
  /** The page's clock, in seconds, when it runs on a fake one; issued tokens follow it. */
  clock: (() => number) | null;
  /** Token refreshes asked for so far. */
  refreshes: number;
  /** How the next refreshes are answered. */
  refreshReply: RefreshReply;
  /**
   * Requests that would have left the machine without a mock.
   * Must stay empty.
   */
  unmocked: string[];
  /** Every request the page made, with its Authorization header, for leak checks. */
  requests: string[];
  /** The `tasks` REST endpoints, in memory, fresh for each test. */
  tasks: TasksBackend;
}

let guestNumber = 0;

export const test = base.extend<{ auth: AuthBackend; tasks: TasksBackend }>({
  /** Shorthand for `auth.tasks`. */
  tasks: [
    async ({ auth }, use) => {
      await use(auth.tasks);
    },
    { scope: "test" },
  ],
  auth: [
    async ({ context }, use) => {
      const tasks = new TasksBackend();
      const auth: AuthBackend = {
        signups: 0,
        reply: "session",
        logouts: [],
        lifetime: LIFETIME_S,
        clock: null,
        refreshes: 0,
        refreshReply: "session",
        unmocked: [],
        requests: [],
        tasks,
      };
      const issue = (userId: string) =>
        fakeSession(userId, auth.lifetime, auth.clock?.() ?? Date.now() / 1000);
      context.on("request", (request) => {
        const { authorization = "" } = request.headers() as Partial<Record<string, string>>;
        auth.requests.push(`${request.method()} ${request.url()} ${authorization}`);
      });

      await context.route(
        (url) => !["localhost", "127.0.0.1"].includes(url.hostname),
        async (route: Route) => {
          const request = route.request();
          const url = new URL(request.url());
          if (
            url.origin === AUTH_ORIGIN &&
            url.pathname === "/auth/v1/signup" &&
            request.method() === "POST"
          ) {
            auth.signups += 1;
            if (auth.reply === "error") {
              await route.fulfill({ status: 500, json: { msg: "raw server message" } });
              return;
            }
            if (auth.reply === "disabled") {
              // Like Supabase Auth: the exposed version header tells supabase-js to read `code`.
              await route.fulfill({
                status: 422,
                headers: {
                  "x-supabase-api-version": "2024-01-01",
                  "access-control-expose-headers": "X-Supabase-Api-Version",
                },
                json: { code: "anonymous_provider_disabled", msg: "raw server message" },
              });
              return;
            }
            guestNumber += 1;
            const id = `00000000-0000-4000-8000-${String(guestNumber).padStart(12, "0")}`;
            await route.fulfill({ status: 200, json: issue(id) });
            return;
          }
          if (
            url.origin === AUTH_ORIGIN &&
            url.pathname === "/auth/v1/token" &&
            url.searchParams.get("grant_type") === "refresh_token" &&
            request.method() === "POST"
          ) {
            auth.refreshes += 1;
            const { refresh_token: token } = request.postDataJSON() as { refresh_token?: string };
            const guest = token?.startsWith(REFRESH_PREFIX)
              ? token.slice(REFRESH_PREFIX.length)
              : "";
            if (auth.refreshReply === "rejected" || !guest) {
              // Like Supabase Auth: the exposed version header tells supabase-js to read `code`.
              await route.fulfill({
                status: 400,
                headers: {
                  "x-supabase-api-version": "2024-01-01",
                  "access-control-expose-headers": "X-Supabase-Api-Version",
                },
                json: { code: "refresh_token_not_found", msg: "raw server message" },
              });
              return;
            }
            await route.fulfill({ status: 200, json: issue(guest) });
            return;
          }
          if (
            url.origin === AUTH_ORIGIN &&
            url.pathname === "/auth/v1/logout" &&
            request.method() === "POST"
          ) {
            auth.logouts.push(guestOfToken(request.headers().authorization) ?? "no guest");
            await route.fulfill({ status: 204 });
            return;
          }
          if (
            url.origin === AUTH_ORIGIN &&
            TABLES.some((table) => url.pathname === `/rest/v1/${table}`)
          ) {
            await tasks.handle(route, url);
            return;
          }
          auth.unmocked.push(`${request.method()} ${request.url()}`);
          await route.abort("blockedbyclient");
        },
      );

      await use(auth);
      expect(auth.unmocked, "requests that left the machine").toEqual([]);
      expect(tasks.unauthenticated, "REST requests made without a guest session").toEqual([]);
      expect(tasks.refusedColumns, "writes the column grants refuse").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
