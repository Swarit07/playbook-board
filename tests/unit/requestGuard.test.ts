import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { base64url, guestToken, storedSession, tokenWith } from "./helpers/guestToken";

const ORIGIN = "https://guard.test";
const REST = `${ORIGIN}/rest/v1/tasks?select=id`;
const GUEST = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const PUBLISHABLE = "sb_publishable_guard_test_key";

const bearer = (token: string) => `Bearer ${token}`;

const network = vi.fn<typeof fetch>(() => Promise.resolve(new Response("[]", { status: 200 })));

beforeEach(() => {
  network.mockClear();
  vi.stubGlobal("fetch", network);
});

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

/** A fresh guard module: the page's user is set once per module, as once per document. */
async function load() {
  const guard = await import("../../src/lib/requestGuard");
  const refusals: string[] = [];
  guard.onRefusal((refusal) => refusals.push(refusal));
  return { ...guard, refusals, send: guard.guardRequests(ORIGIN) };
}

async function expectRefused(response: Response) {
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({
    code: "42501",
    details: null,
    hint: null,
    message: "permission denied",
  });
}

/** base64url of raw bytes, given as a binary string: for payloads that are not UTF-8. */
const rawSegment = (binary: string) =>
  btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

describe("bearerUser", () => {
  it("reads the user a token names, base64url and UTF-8 included", async () => {
    const { bearerUser } = await load();
    expect(bearerUser(bearer(guestToken(GUEST)))).toBe(GUEST);
    // "?>" and "~" give "/" and "+" in base64, so "_" and "-" in base64url.
    expect(bearerUser(bearer(tokenWith({ sub: "gäst?>~" })))).toBe("gäst?>~");
  });

  it.each([
    ["no header", undefined],
    ["null", null],
    ["a number", 42],
    ["an object", { user: GUEST }],
    ["an empty header", ""],
    ["another scheme", `Basic ${guestToken(GUEST)}`],
    ["no scheme", guestToken(GUEST)],
    ["the publishable key", bearer(PUBLISHABLE)],
    ["two segments", bearer(guestToken(GUEST).split(".").slice(0, 2).join("."))],
    ["four segments", bearer(`${guestToken(GUEST)}.extra`)],
    ["an empty signature", bearer(`${guestToken(GUEST).split(".").slice(0, 2).join(".")}.`)],
    ["characters outside base64url", bearer("a.b+c/d=.e")],
    ["a payload that is not base64", bearer("a.b.c")],
    ["a payload that is not JSON", bearer(`a.${base64url("not json")}.c`)],
    ["a payload that is not an object", bearer(`a.${base64url("42")}.c`)],
    ["a null payload", bearer(`a.${base64url("null")}.c`)],
    ["no sub", bearer(tokenWith({ role: "authenticated" }))],
    ["an empty sub", bearer(tokenWith({ sub: "" }))],
    ["a sub that is not a string", bearer(tokenWith({ sub: 7 }))],
    ["a payload that is not UTF-8", bearer(`a.${btoa("ÿþ").replace(/=+$/, "")}.c`)],
    // Decoded leniently, the byte 0xFF would read as U+FFFD and give a sub that looks valid.
    ["a sub whose bytes are not UTF-8", bearer(`a.${rawSegment('{"sub":"\xff"}')}.c`)],
  ])("names no user for %s", async (_, header) => {
    const { bearerUser } = await load();
    expect(bearerUser(header)).toBeNull();
  });
});

describe("claimPageUser", () => {
  it("lets the first user claim the page, and no other after", async () => {
    const { claimPageUser, isPageUser } = await load();
    expect(isPageUser(GUEST)).toBe(false);

    expect(claimPageUser(GUEST)).toBe(true);
    expect(claimPageUser(GUEST)).toBe(true);
    expect(claimPageUser(OTHER)).toBe(false);

    expect(isPageUser(GUEST)).toBe(true);
    expect(isPageUser(OTHER)).toBe(false);
  });
});

describe("guardRequests", () => {
  it("sends a request of the page's user with its own arguments, signal and body untouched", async () => {
    const { claimPageUser, send, refusals } = await load();
    claimPageUser(GUEST);
    const signal = new AbortController().signal;
    const body = JSON.stringify({ title: "x" });
    const init = {
      method: "PATCH",
      headers: { Authorization: bearer(guestToken(GUEST)) },
      signal,
      body,
    };

    const response = await send(REST, init);

    expect(response.status).toBe(200);
    expect(network).toHaveBeenCalledTimes(1);
    const [sentInput, sentInit] = network.mock.calls[0] ?? [];
    expect(sentInput).toBe(REST);
    expect(sentInit).toBe(init);
    expect(sentInit?.signal).toBe(signal);
    expect(sentInit?.body).toBe(body);
    expect(refusals).toEqual([]);
  });

  it("reads the bearer from a Request, from Headers or pairs, and the init's over the Request's", async () => {
    const { claimPageUser, send, refusals } = await load();
    claimPageUser(GUEST);
    const own = new Request(REST, { headers: { Authorization: bearer(guestToken(GUEST)) } });
    const other = new Request(REST, { headers: { Authorization: bearer(guestToken(OTHER)) } });

    await send(own);
    await send(REST, { headers: new Headers({ authorization: bearer(guestToken(GUEST)) }) });
    await send(REST, { headers: [["Authorization", bearer(guestToken(GUEST))]] });
    await send(other, { headers: { Authorization: bearer(guestToken(GUEST)) } });
    await expectRefused(await send(own, { headers: { Authorization: bearer(guestToken(OTHER)) } }));
    await expectRefused(await send(other));

    expect(network).toHaveBeenCalledTimes(4);
    expect(network.mock.calls[0]?.[0]).toBe(own);
    expect(refusals).toEqual(["other-guest", "other-guest"]);
  });

  it.each([
    ["another guest's token", bearer(guestToken(OTHER)), "other-guest"],
    ["the publishable key alone", bearer(PUBLISHABLE), "no-guest"],
    ["a token naming no user", bearer(tokenWith({ role: "anon" })), "no-guest"],
    ["a malformed token", "Bearer not.a.token!", "no-guest"],
  ])("refuses %s without sending, and says so", async (_, authorization, kind) => {
    const { claimPageUser, send, refusals } = await load();
    claimPageUser(GUEST);

    await expectRefused(await send(REST, { headers: { Authorization: authorization } }));

    expect(network).not.toHaveBeenCalled();
    expect(refusals).toEqual([kind]);
  });

  it("refuses a request with no Authorization header", async () => {
    const { claimPageUser, send, refusals } = await load();
    claimPageUser(GUEST);

    await expectRefused(await send(REST));
    await expectRefused(await send(REST, { headers: { apikey: PUBLISHABLE } }));

    expect(network).not.toHaveBeenCalled();
    expect(refusals).toEqual(["no-guest", "no-guest"]);
  });

  it("refuses every data request while the page has no user yet", async () => {
    const { send, refusals } = await load();

    await expectRefused(
      await send(REST, { headers: { Authorization: bearer(guestToken(GUEST)) } }),
    );

    expect(network).not.toHaveBeenCalled();
    expect(refusals).toEqual(["no-guest"]);
  });

  it("stops telling a listener once it unsubscribes", async () => {
    const { claimPageUser, onRefusal, send, refusals } = await load();
    claimPageUser(GUEST);
    const heard = vi.fn();
    const stop = onRefusal(heard);

    stop();
    await expectRefused(
      await send(REST, { headers: { Authorization: bearer(guestToken(OTHER)) } }),
    );

    expect(heard).not.toHaveBeenCalled();
    expect(refusals).toEqual(["other-guest"]);
  });

  it("guards a relative or differently cased data path, and the bare /rest/v1", async () => {
    const { claimPageUser, send } = await load();
    claimPageUser(GUEST);
    const headers = { Authorization: bearer(guestToken(OTHER)) };

    for (const path of ["/rest/v1/tasks", `${ORIGIN}/REST/V1/tasks`, `${ORIGIN}/rest/v1`]) {
      await expectRefused(await send(path, { headers }));
    }
    await expectRefused(await send(new URL(REST), { headers }));
    expect(network).not.toHaveBeenCalled();
  });

  it("never holds back auth or other paths, with no page user and with another guest's token", async () => {
    const { send, refusals } = await load();
    const urls = [
      `${ORIGIN}/auth/v1/signup`,
      `${ORIGIN}/auth/v1/token?grant_type=refresh_token`,
      `${ORIGIN}/auth/v1/logout`,
      `${ORIGIN}/rest/v10/tasks`,
      "https://elsewhere.test/rest/v1/tasks",
    ];

    for (const url of urls) {
      const init = { headers: { Authorization: bearer(guestToken(OTHER)) } };
      await send(url, init);
      expect(network).toHaveBeenLastCalledWith(url, init);
    }
    expect(refusals).toEqual([]);
  });

  it.each([
    ["a number as the input", 42, undefined],
    ["null as the input", null, undefined],
    ["an object as the input", { url: REST }, undefined],
    ["an unreadable URL", "http://[", undefined],
    ["headers that cannot be read", REST, { headers: 5 }],
    ["a header value that is not text", REST, { headers: { Authorization: { sub: GUEST } } }],
  ])("refuses, never throws, for %s", async (_, input, init) => {
    const { claimPageUser, send } = await load();
    claimPageUser(GUEST);

    const call = () => send(input as unknown as RequestInfo, init as unknown as RequestInit);

    expect(call).not.toThrow();
    await expectRefused(await call());
    expect(network).not.toHaveBeenCalled();
  });

  it("answers each refusal with a new response, and a listener's fault does not escape", async () => {
    vi.useFakeTimers();
    const { claimPageUser, onRefusal, send } = await load();
    claimPageUser(GUEST);
    onRefusal(() => {
      throw new Error("listener fault");
    });
    const init = { headers: { Authorization: bearer(guestToken(OTHER)) } };

    const first = await send(REST, init);
    const second = await send(REST, init);

    expect(first).not.toBe(second);
    await expectRefused(first);
    await expectRefused(second);
    vi.clearAllTimers();
  });

  it("stops telling a listener once it unsubscribes", async () => {
    const { claimPageUser, onRefusal, send } = await load();
    claimPageUser(GUEST);
    const heard = vi.fn();
    const stop = onRefusal(heard);
    const init = { headers: { Authorization: bearer(guestToken(OTHER)) } };

    await send(REST, init);
    stop();
    await send(REST, init);

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("logs nothing, and its answer holds neither the token nor the user", async () => {
    const printed = (["log", "info", "warn", "error", "debug"] as const).map((method) =>
      vi.spyOn(console, method),
    );
    const { claimPageUser, send } = await load();
    claimPageUser(GUEST);
    const token = guestToken(OTHER);

    const text = await (await send(REST, { headers: { Authorization: bearer(token) } })).text();
    await send(REST);
    await send(REST, { headers: { Authorization: bearer(guestToken(GUEST)) } });

    for (const spy of printed) expect(spy).not.toHaveBeenCalled();
    expect(text).not.toContain(token);
    expect(text).not.toContain(OTHER);
    expect(text).not.toContain(GUEST);
  });
});

describe("the guard under the real client", () => {
  const STORAGE_KEY = "sb-guard-auth-token";

  beforeEach(() => {
    vi.stubEnv("VITE_SUPABASE_URL", ORIGIN);
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", PUBLISHABLE);
  });

  async function loadClient(stored: string | null, claimed: string | null) {
    if (stored) localStorage.setItem(STORAGE_KEY, JSON.stringify(storedSession(stored)));
    const guard = await import("../../src/lib/requestGuard");
    if (claimed) guard.claimPageUser(claimed);
    const api = await import("../../src/features/board/data/api");
    const errors = await import("../../src/features/board/data/errors");
    return { ...api, ...errors };
  }

  const failureOf = (promise: Promise<unknown>) =>
    promise.then(
      () => null,
      (error: unknown) => error,
    );

  it("sends a data request of the page's guest with that guest's token", async () => {
    const { fetchTasks } = await loadClient(GUEST, GUEST);

    await fetchTasks();

    expect(network).toHaveBeenCalledTimes(1);
    const [url, init] = network.mock.calls[0] ?? [];
    expect(url).toEqual(expect.stringMatching(/^https:\/\/guard\.test\/rest\/v1\/tasks\?/));
    // The token stored for the guest, not one built again: a rebuilt token's iat could differ.
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as {
      access_token: string;
    };
    expect(new Headers(init?.headers).get("authorization")).toBe(bearer(stored.access_token));
  });

  it("never sends one when another guest is stored, and the save fails as the server's no-user answer", async () => {
    const { updateTask, classifyDataError, describeDataError } = await loadClient(OTHER, GUEST);

    const error = await failureOf(updateTask(GUEST, { title: "x" }));

    expect(network).not.toHaveBeenCalled();
    expect(error).toMatchObject({ status: 401, code: "42501" });
    expect(describeDataError("save", classifyDataError(error, true))).toBe(
      "Could not save the change. Your session has expired. Reload the page, then retry.",
    );
  });

  it("reads a refusal exactly as the server's answer to a request with no user", async () => {
    // What PostgREST answers when the `anon` role, which has no table access, asks for data.
    network.mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            code: "42501",
            details: null,
            hint: null,
            message: "permission denied for table tasks",
          }),
          {
            status: 401,
            statusText: "Unauthorized",
            headers: { "content-type": "application/json; charset=utf-8" },
          },
        ),
      ),
    );
    const server = await loadClient(GUEST, GUEST);
    const fromServer = await failureOf(server.fetchTasks());
    const savedOnServer = await failureOf(server.updateTask(GUEST, { title: "x" }));
    expect(network).toHaveBeenCalledTimes(2);
    vi.resetModules();
    localStorage.clear();
    network.mockClear();
    // No session: supabase-js falls back to the publishable key, which the guard refuses.
    const local = await loadClient(null, GUEST);
    const fromGuard = await failureOf(local.fetchTasks());
    const savedByGuard = await failureOf(local.updateTask(GUEST, { title: "x" }));

    expect(network).not.toHaveBeenCalled();
    for (const [guarded, served] of [
      [fromGuard, fromServer],
      [savedByGuard, savedOnServer],
    ]) {
      expect(guarded).toBeInstanceOf(local.DataRequestError);
      expect(served).toBeInstanceOf(server.DataRequestError);
      expect(guarded).toMatchObject({ status: 401, code: "42501" });
      expect(served).toMatchObject({ status: 401, code: "42501" });
    }
    // Each load has its own error class, so each error is read by its own data layer.
    const copy = (layer: typeof local, error: unknown, action: "load" | "save") =>
      layer.describeDataError(action, layer.classifyDataError(error, true));
    expect(copy(local, fromGuard, "load")).toBe(copy(server, fromServer, "load"));
    expect(copy(local, fromGuard, "load")).toBe(
      "Could not load your board. Your session has expired. Reload the page.",
    );
    expect(copy(local, savedByGuard, "save")).toBe(copy(server, savedOnServer, "save"));
  });
});
