import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WRITE_TIMEOUT_MS } from "../../src/lib/withDeadline";
import { storedSession } from "./helpers/guestToken";

/**
 * The real supabase-js client over a fetch that, like a stalled connection, never answers and
 * only ends when its signal aborts. Shows how an abandoned write is reported, without assuming it.
 */

const ID = "00000000-0000-4000-8000-00000000000a";
const GUEST = "00000000-0000-4000-8000-0000000000e1";

const stalledFetch = vi.fn(
  (_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(init.signal?.reason as Error);
      });
    }),
);

beforeEach(() => {
  vi.useFakeTimers();
  stalledFetch.mockClear();
  vi.stubGlobal("fetch", stalledFetch);
  vi.stubEnv("VITE_SUPABASE_URL", "https://deadline.test");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test_key");
});

afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** The client as the board uses it: a stored guest, claimed as the page's, so the guard sends. */
async function load() {
  localStorage.setItem("sb-deadline-auth-token", JSON.stringify(storedSession(GUEST)));
  const { claimPageUser } = await import("../../src/lib/requestGuard");
  claimPageUser(GUEST);
  const api = await import("../../src/features/board/data/api");
  const errors = await import("../../src/features/board/data/errors");
  return { ...api, ...errors };
}

describe("a task write that never answers, through the real client", () => {
  it.each([
    [
      "a move",
      async ({ updateTaskPositions }: Awaited<ReturnType<typeof load>>) => {
        await updateTaskPositions([{ id: ID, status: "done", position: 1000 }]);
      },
    ],
    [
      "a create",
      async ({ insertTask }: Awaited<ReturnType<typeof load>>) => {
        await insertTask({ id: ID, title: "Untitled task", status: "todo", position: 1000 });
      },
    ],
  ])("ends %s after the deadline as status 0 with no code, read as offline", async (_, write) => {
    const loaded = await load();
    const { DataRequestError, classifyDataError } = loaded;
    const outcome = write(loaded).then(
      () => null,
      (error: unknown) => error,
    );

    await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS - 1);
    expect(stalledFetch).toHaveBeenCalledTimes(1);
    const signal = stalledFetch.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    const error = await outcome;

    expect(signal?.aborted).toBe(true);
    expect(error).toBeInstanceOf(DataRequestError);
    expect(error).toMatchObject({ status: 0, code: "" });
    expect(classifyDataError(error, true)).toBe("offline");
    // An aborted write is not retried by the client: the request was made once.
    expect(stalledFetch).toHaveBeenCalledTimes(1);
  });
});
