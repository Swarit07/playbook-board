/**
 * Keeps this page from sending a data request as any guest but its own.
 *
 * A page shows one guest's board. Its user is claimed once, when the session gate first has a
 * session, and never changes: every switch of guest replaces or reloads the document. The guard
 * sits under the Supabase client and looks at each `/rest/v1` request just before it would be
 * sent. It reads the user named by the bearer token actually attached, not the stored session,
 * and sends the request only when that user is the page's. Anything else is answered here, never
 * sent: a token of another guest, the publishable key alone, no token, or anything it cannot read.
 *
 * The token is decoded, not verified. That is enough because the guard only ever withholds: the
 * server still verifies every request it lets through, and acts as exactly the user it compared.
 * Neither the token nor the user it names is logged, kept, or passed on.
 */

/** Why a request was refused. Only the kind is told, never the token or the user it names. */
export type Refusal = "other-guest" | "no-guest";

let pageUser: string | null = null;
const listeners = new Set<(refusal: Refusal) => void>();

/**
 * Makes `id` this page's user, if it has none yet. Returns whether the page's user is `id`: a
 * different user later is refused and changes nothing.
 */
export function claimPageUser(id: string): boolean {
  pageUser ??= id;
  return pageUser === id;
}

/** Whether `id` is this page's user. */
export function isPageUser(id: string): boolean {
  return pageUser === id;
}

/** Tells `listener` of each refusal, as it happens and before the request's caller hears. */
export function onRefusal(listener: (refusal: Refusal) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const BEARER = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/;

function decodeSegment(segment: string): unknown {
  const base64 = segment.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
  const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

/**
 * The user a bearer token names: the `sub` of its payload, read without verifying the token.
 * Null for anything else, such as no header, another scheme, the publishable key, or a payload
 * that is not JSON or has no `sub`.
 */
export function bearerUser(authorization: unknown): string | null {
  if (typeof authorization !== "string") return null;
  const payload = BEARER.exec(authorization)?.[2];
  if (payload === undefined) return null;
  try {
    const claims = decodeSegment(payload);
    if (typeof claims !== "object" || claims === null || !("sub" in claims)) return null;
    return typeof claims.sub === "string" && claims.sub !== "" ? claims.sub : null;
  } catch {
    return null;
  }
}

const REST_PATH = /^\/rest\/v1(?:\/|$)/i;

/** Where a request goes, read as fetch would read it, or null when it cannot be read. */
function destination(input: unknown, origin: string): URL | null {
  const raw =
    input instanceof Request
      ? input.url
      : input instanceof URL
        ? input.href
        : typeof input === "string"
          ? input
          : null;
  return raw === null ? null : new URL(raw, origin);
}

/** The Authorization header fetch would send: the init's headers when given, else the Request's. */
function authorizationOf(input: unknown, init: RequestInit | undefined): string | null {
  const headers = init?.headers ?? (input instanceof Request ? input.headers : undefined);
  return new Headers(headers).get("authorization");
}

function judge(input: unknown, init: RequestInit | undefined, origin: string): Refusal | null {
  try {
    const url = destination(input, origin);
    if (url === null) return "no-guest";
    if (url.origin !== origin || !REST_PATH.test(url.pathname)) return null;
    const user = bearerUser(authorizationOf(input, init));
    if (user === null || pageUser === null) return "no-guest";
    return user === pageUser ? null : "other-guest";
  } catch {
    return "no-guest";
  }
}

/**
 * What the server answers a data request with no user (the `anon` role has no access): 401 with
 * code 42501. A refusal answers the same, so the data layer treats it exactly as it would that
 * answer: postgrest-js does not retry it, and a read's query retries it once, as any failed read.
 */
function refusedResponse(): Response {
  return new Response(
    JSON.stringify({ code: "42501", details: null, hint: null, message: "permission denied" }),
    {
      status: 401,
      statusText: "Unauthorized",
      headers: { "content-type": "application/json; charset=utf-8" },
    },
  );
}

function tell(refusal: Refusal): void {
  for (const listener of listeners) {
    try {
      listener(refusal);
    } catch (error) {
      // A listener's fault must not make the guard throw; it still surfaces, apart from the guard.
      setTimeout(() => {
        throw error;
      });
    }
  }
}

/**
 * A fetch for the Supabase client, given the project's origin. Requests other than `/rest/v1`
 * on that origin pass through untouched; auth requests are never held back. A `/rest/v1` request
 * is sent, with its own arguments untouched, only when its bearer names this page's user.
 * Otherwise it is answered locally as refused, after the listeners are told. Never throws.
 */
export function guardRequests(origin: string): typeof fetch {
  return (input, init) => {
    const refusal = judge(input, init, origin);
    if (refusal === null) return globalThis.fetch(input, init);
    tell(refusal);
    return Promise.resolve(refusedResponse());
  };
}
