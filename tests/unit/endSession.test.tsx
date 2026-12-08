import { AuthRetryableFetchError, type AuthError } from "@supabase/supabase-js";
import {
  MutationObserver,
  onlineManager,
  QueryClientProvider,
  type QueryClient,
} from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissAllToasts, showToast, useToasts } from "../../src/components/toast/toastStore";
import {
  invalidateAfter,
  taskMutationKey,
  writeOptimistically,
} from "../../src/features/board/data/mutationSupport";
import { holdLists, releaseLists } from "../../src/features/team/data/writeSupport";
import { createQueryClient } from "../../src/lib/queryClient";
import { queryKeys } from "../../src/lib/queryKeys";

type Result = { data: unknown; error: { code: string; message: string } | null; status: number };

const removeTask = vi.fn<(id: unknown) => Promise<Result>>();

const fakeClient = {
  from: () => ({
    delete: () => ({
      eq: (_column: string, id: unknown) => ({
        select: () => ({ abortSignal: () => removeTask(id) }),
      }),
    }),
  }),
};

vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: fakeClient } }));

const { useDeleteTask } = await import("../../src/features/board/data/useDeleteTask");
const { pendingDeletes } = await import("../../src/features/board/data/pendingDeletes");
const { failedDrafts } = await import("../../src/features/task/data/failedDrafts");
const {
  endGuestSession,
  END_DROPPED_COPY,
  END_FAILED_COPY,
  forgetInMemory,
  releaseWrites,
  stopWrites,
} = await import("../../src/features/auth/endSession");
const { ENDED_MARK, isSessionEnded } = await import("../../src/features/auth/sessionMark");
const { sessionView } = await import("../../src/features/auth/sessionView");

const TASK = "00000000-0000-4000-8000-00000000000a";
const COMMENT = "00000000-0000-4000-8000-0000000000c1";
const CONTENT = "user content that must not outlive the guest";

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Who the browser is signed in as, as storage would say at the moment a request is made. */
const browser: { guest: string | null } = { guest: "guest-1" };

function makeAuth(
  answer: () => Promise<{ error: AuthError | null }> = () => Promise.resolve({ error: null }),
) {
  return {
    signOut: vi.fn(async () => {
      const result = await answer();
      if (!result.error) browser.guest = null;
      return result;
    }),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/** A task write through the shared write scope. Records the guest it ran as, if it ever runs. */
function taskWrite(fn: () => Promise<unknown>) {
  const ranAs: (string | null)[] = [];
  const observer = new MutationObserver(client, {
    mutationKey: [...taskMutationKey, "test"],
    mutationFn: () => {
      ranAs.push(browser.guest);
      return fn();
    },
  });
  return {
    ranAs,
    send: () => {
      observer.mutate().catch(() => undefined);
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function toasts() {
  return renderHook(() => useToasts()).result;
}

beforeEach(() => {
  client = createQueryClient();
  browser.guest = "guest-1";
  localStorage.clear();
  removeTask.mockReset();
  removeTask.mockResolvedValue({ data: [{ id: TASK }], error: null, status: 200 });
});

/** The browser reconnecting, as the client hears it. */
async function reconnect() {
  window.dispatchEvent(new Event("online"));
  await client.resumePausedMutations();
  await flush();
}

afterEach(() => {
  vi.restoreAllMocks();
  releaseWrites();
  dismissAllToasts();
  client.clear();
});

describe("endGuestSession", () => {
  it("refuses offline: nothing is sent, stopped or cleared", async () => {
    client.setQueryData(queryKeys.tasks(), [{ id: TASK, title: CONTENT }]);
    localStorage.setItem("playbook:demo-tasks:guest-1", "[]");
    const auth = makeAuth();
    const leave = vi.fn();
    onlineManager.setOnline(false);

    const outcome = await endGuestSession(client, auth, leave);

    expect(outcome).toEqual({ ended: false, reason: "offline" });
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(leave).not.toHaveBeenCalled();
    expect(client.getQueryData(queryKeys.tasks())).toHaveLength(1);
    expect(localStorage.getItem("playbook:demo-tasks:guest-1")).toBe("[]");
    expect(sessionView(client).get().kind).toBe("live");
    expect(isSessionEnded()).toBe(false);
  });

  it("refuses when the browser says it is offline, even before the client has noticed", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const auth = makeAuth();

    expect(await endGuestSession(client, auth, vi.fn())).toEqual({
      ended: false,
      reason: "offline",
    });
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it("stops every write and leaves the page before signing out", async () => {
    const held = deferred<unknown>();
    const first = taskWrite(() => held.promise);
    first.send();
    const deletes = renderHook(() => useDeleteTask(), { wrapper });
    act(() => {
      deletes.result.current(TASK, () => undefined);
    });
    await flush();
    expect(pendingDeletes(client).entries()).toHaveLength(1);

    const seen: unknown[] = [];
    const auth = makeAuth(() => {
      seen.push({
        writes: client.getMutationCache().getAll().length,
        deletes: pendingDeletes(client).entries().length,
        view: sessionView(client).get().kind,
        online: onlineManager.isOnline(),
      });
      return Promise.resolve({ error: null });
    });

    await endGuestSession(client, auth, vi.fn());

    expect(seen).toEqual([{ writes: 0, deletes: 0, view: "ending", online: false }]);
    held.resolve(null);
  });

  it("never starts a queued, paused or late write, not even under a later guest", async () => {
    const held = deferred<unknown>();
    const first = taskWrite(() => held.promise);
    const queued = taskWrite(() => Promise.resolve(null));
    first.send();
    queued.send();
    await flush();
    expect(first.ranAs).toEqual(["guest-1"]);
    expect(queued.ranAs).toEqual([]);

    const signingOut = deferred<{ error: AuthError | null }>();
    const auth = makeAuth(() => signingOut.promise);
    const ending = endGuestSession(client, auth, vi.fn());
    const late = taskWrite(() => Promise.resolve(null));
    late.send();
    signingOut.resolve({ error: null });
    await ending;

    browser.guest = "guest-2";
    held.resolve(null);
    await reconnect();

    expect(queued.ranAs).toEqual([]);
    expect(late.ranAs).toEqual([]);
    expect(first.ranAs).toEqual(["guest-1"]);
  });

  it("drops a delete waiting on Undo without sending it, also when the board goes away", async () => {
    const deletes = renderHook(() => useDeleteTask(), { wrapper });
    act(() => {
      deletes.result.current(TASK, () => undefined);
    });
    const shown = toasts();
    expect(shown.current).toHaveLength(1);

    await act(() => endGuestSession(client, makeAuth(), vi.fn()));
    deletes.unmount();
    browser.guest = "guest-2";
    await reconnect();

    expect(removeTask).not.toHaveBeenCalled();
    expect(pendingDeletes(client).entries()).toEqual([]);
    expect(shown.current).toEqual([]);
  });

  it("clears every store of the guest, keeps the mark, then leaves for Sign in", async () => {
    client.setQueryData(queryKeys.tasks(), [{ id: TASK, title: CONTENT }]);
    const failed = taskWrite(() => Promise.reject(new Error(CONTENT)));
    failed.send();
    await flush();
    failedDrafts(client).add({
      commentId: COMMENT,
      taskId: TASK,
      body: CONTENT,
      toastId: showToast({ tone: "error", message: "Could not send the comment." }),
      retry: () => undefined,
    });
    showToast({
      tone: "error",
      message: "Could not save the change.",
      action: { label: "Retry", onAction: () => undefined },
    });
    localStorage.setItem("playbook:demo-tasks:guest-1", JSON.stringify([TASK]));
    localStorage.setItem("playbook:insights-order:guest-1", "[]");
    localStorage.setItem("playbook:insights-order", "[]");
    localStorage.setItem("unrelated", "kept");
    const shown = toasts();
    const leave = vi.fn();

    const outcome = await act(() => endGuestSession(client, makeAuth(), leave));

    expect(outcome).toEqual({ ended: true });
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(client.getMutationCache().getAll()).toEqual([]);
    expect(failedDrafts(client).find(COMMENT)).toBeNull();
    expect(shown.current).toEqual([]);
    expect(Object.keys(localStorage).sort()).toEqual([ENDED_MARK, "unrelated"]);
    expect(isSessionEnded()).toBe(true);
    expect(leave).toHaveBeenCalledWith("/sign-in");
  });

  it("says changes still saving may not have been saved when signing out fails after dropping some", async () => {
    const held = deferred<unknown>();
    taskWrite(() => held.promise).send();
    taskWrite(() => Promise.resolve(null)).send();
    await flush();
    const shown = toasts();
    const auth = makeAuth(() =>
      Promise.resolve({ error: new AuthRetryableFetchError("raw server message", 0) }),
    );

    await act(() => endGuestSession(client, auth, vi.fn()));

    expect(shown.current.map((toast) => toast.message)).toEqual([
      `${END_FAILED_COPY} ${END_DROPPED_COPY}`,
    ]);
    held.resolve(null);
  });

  it("clears nothing when signing out fails, brings the board back and says so", async () => {
    client.setQueryData(queryKeys.tasks(), [{ id: TASK, title: CONTENT }]);
    failedDrafts(client).add({
      commentId: COMMENT,
      taskId: TASK,
      body: CONTENT,
      toastId: null,
      retry: () => undefined,
    });
    localStorage.setItem("playbook:demo-tasks:guest-1", "[]");
    const shown = toasts();
    const leave = vi.fn();
    const auth = makeAuth(() =>
      Promise.resolve({ error: new AuthRetryableFetchError("raw server message", 0) }),
    );

    const outcome = await act(() => endGuestSession(client, auth, leave));

    expect(outcome).toEqual({ ended: false, reason: "failed" });
    expect(leave).not.toHaveBeenCalled();
    expect(client.getQueryData(queryKeys.tasks())).toHaveLength(1);
    expect(client.getQueryState(queryKeys.tasks())?.isInvalidated).toBe(true);
    expect(failedDrafts(client).find(COMMENT)).not.toBeNull();
    expect(localStorage.getItem("playbook:demo-tasks:guest-1")).toBe("[]");
    expect(isSessionEnded()).toBe(false);
    expect(onlineManager.isOnline()).toBe(true);
    expect(sessionView(client).get()).toEqual({ kind: "live" });
    expect(sessionView(client).takeReturnFocus()).toBe(true);
    expect(shown.current.map((toast) => toast.message)).toEqual([END_FAILED_COPY]);
    expect(JSON.stringify(shown.current)).not.toContain("raw server message");
  });
});

describe("stopWrites", () => {
  it("lets a write still sending end quietly, even when its hook hands its steps over again", async () => {
    let fail!: (error: Error) => void;
    const steps = vi.fn();
    const settled = vi.fn();
    const options = {
      mutationKey: [...taskMutationKey, "sending"],
      mutationFn: () =>
        new Promise<never>((_resolve, reject) => {
          fail = reject;
        }),
      onSuccess: steps,
      onError: () => {
        steps();
        client.setQueryData(queryKeys.tasks(), [{ id: TASK, title: CONTENT }]);
        showToast({ tone: "error", message: "Could not save the change." });
      },
      onSettled: settled,
    };
    const observer = new MutationObserver(client, options);
    observer.mutate(undefined).catch(() => undefined);
    await flush();
    const shown = toasts();

    expect(stopWrites(client)).toBe(true);
    // As the hook does after each render while its write is pending.
    observer.setOptions({ ...options });
    fail(new Error("refused"));
    await flush();

    expect(steps).not.toHaveBeenCalled();
    // It still settles, so it releases what it held.
    expect(settled).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(queryKeys.tasks())).toBeUndefined();
    expect(shown.current).toEqual([]);
    expect(client.isMutating()).toBe(0);
  });

  it("after a failed end with a write in flight, later writes refetch as on a clean client", async () => {
    const held = deferred<unknown>();
    /** A write shaped like the app's: it holds the lists it touches and counts itself in flight. */
    const write = (answer: () => Promise<unknown>) => {
      const observer = new MutationObserver(client, {
        mutationKey: [...taskMutationKey, "shaped"],
        mutationFn: answer,
        onMutate: async () => {
          await holdLists(client, [queryKeys.members()]);
          return writeOptimistically(client, (tasks) => tasks);
        },
        onSettled: () => {
          releaseLists(client, [queryKeys.members()]);
          invalidateAfter(client, TASK);
        },
      });
      return observer.mutate(undefined).catch(() => undefined);
    };
    const freshLists = () => {
      client.setQueryData(queryKeys.tasks(), []);
      client.setQueryData(queryKeys.members(), []);
    };
    const invalidated = () => [
      client.getQueryState(queryKeys.tasks())?.isInvalidated,
      client.getQueryState(queryKeys.members())?.isInvalidated,
    ];
    freshLists();
    const inFlight = write(() => held.promise);
    await flush();
    const auth = makeAuth(() =>
      Promise.resolve({ error: new AuthRetryableFetchError("raw server message", 0) }),
    );
    expect((await act(() => endGuestSession(client, auth, vi.fn()))).ended).toBe(false);
    held.resolve(null);
    await inFlight;
    freshLists();

    await write(() => Promise.resolve(null));

    expect(invalidated()).toEqual([true, true]);
  });

  it("leaves no row behind from a write still holding its lists when the board was left", async () => {
    const sent = vi.fn(() => Promise.resolve(null));
    new MutationObserver(client, {
      mutationKey: [...taskMutationKey, "subtask-shaped"],
      mutationFn: sent,
      onMutate: async () => {
        await holdLists(client, [queryKeys.subtasks()]);
        client.setQueryData(queryKeys.subtasks(), [{ id: "row", title: CONTENT }]);
      },
    })
      .mutate(undefined)
      .catch(() => undefined);

    // The write is between its first steps: waiting for its lists' fetches to stop.
    stopWrites(client);
    forgetInMemory(client);
    await flush();

    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(client.getQueryData(queryKeys.subtasks())).toBeUndefined();
    expect(sent).not.toHaveBeenCalled();
    expect(client.isMutating()).toBe(0);
    expect(client.getMutationCache().getAll()).toEqual([]);
  });
});

describe("the seal on a left board", () => {
  /** A write with every step recorded, started now. */
  function lateWrite(steps: () => void, sent: () => Promise<null>) {
    new MutationObserver<null, Error, { body: string }>(client, {
      mutationKey: [...taskMutationKey, "late"],
      mutationFn: sent,
      onMutate: steps,
      onSuccess: steps,
      onError: steps,
    })
      .mutate({ body: CONTENT })
      .catch(() => undefined);
  }

  it("drops a write started after the board was left, before any of its steps run", async () => {
    const steps = vi.fn();
    const sent = vi.fn(() => Promise.resolve(null));
    stopWrites(client);
    forgetInMemory(client);

    lateWrite(steps, sent);
    await flush();

    expect(steps).not.toHaveBeenCalled();
    expect(sent).not.toHaveBeenCalled();
    expect(client.getMutationCache().getAll()).toEqual([]);
  });

  it("never seals a board whose end failed: reads and writes after it stay", async () => {
    const auth = makeAuth(() =>
      Promise.resolve({ error: new AuthRetryableFetchError("raw server message", 0) }),
    );
    await act(() => endGuestSession(client, auth, vi.fn()));
    const steps = vi.fn();
    const sent = vi.fn(() => Promise.resolve(null));

    client.setQueryData(queryKeys.members(), []);
    lateWrite(steps, sent);
    await flush();

    expect(client.getQueryData(queryKeys.members())).toEqual([]);
    expect(steps).toHaveBeenCalledTimes(2);
    expect(sent).toHaveBeenCalledTimes(1);
  });
});

describe("the holds of writes a failed end dropped", () => {
  const COMMENTS = queryKeys.taskComments(TASK);

  /**
   * A write shaped like the app's, in the shared write scope unless `scoped` is false: a task
   * write counts itself in flight, a comment holds its list; each gives that back when it settles.
   */
  function write(
    kind: "task" | "comment",
    answer: () => Promise<unknown>,
    { settled = vi.fn(), gate = Promise.resolve(), scoped = true } = {},
  ) {
    return new MutationObserver(client, {
      mutationKey: scoped ? [...taskMutationKey, kind] : [kind],
      mutationFn: answer,
      onMutate: async () => {
        if (kind === "task") await writeOptimistically(client, (tasks) => tasks);
        else await holdLists(client, [COMMENTS]);
        await gate;
      },
      onSettled: () => {
        settled();
        if (kind === "task") invalidateAfter(client, TASK);
        else releaseLists(client, [COMMENTS]);
      },
    })
      .mutate(undefined)
      .catch(() => undefined);
  }
  const done = () => Promise.resolve(null);
  const fresh = () => {
    client.setQueryData(queryKeys.tasks(), []);
    client.setQueryData(COMMENTS, []);
  };
  const invalidated = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated;
  const failEnd = (during: () => void = () => undefined) =>
    act(() =>
      endGuestSession(
        client,
        makeAuth(() => {
          during();
          return Promise.resolve({ error: new AuthRetryableFetchError("raw server message", 0) });
        }),
        vi.fn(),
      ),
    );

  it("lets a save and a comment made after the failed end refetch once they settle", async () => {
    const held = deferred<unknown>();
    const sending = write("task", () => held.promise);
    await flush();
    // Queued behind the save on the wire, so dropped before they could start.
    void write("task", done);
    void write("comment", done);
    await flush();
    await failEnd();
    held.resolve(null);
    await sending;
    fresh();

    await write("task", done);
    await write("comment", done);

    expect(invalidated(queryKeys.tasks())).toBe(true);
    expect(invalidated(COMMENTS)).toBe(true);
  });

  it("keeps the counts exact: a write still in flight holds the refetch back", async () => {
    const held = deferred<unknown>();
    const sending = write("task", () => held.promise);
    await flush();
    void write("task", done);
    await flush();
    await failEnd();
    const later = deferred<unknown>();
    const after = write("task", () => later.promise);
    await flush();
    fresh();

    held.resolve(null);
    await sending;
    expect(invalidated(queryKeys.tasks())).toBe(false);

    later.resolve(null);
    await after;
    expect(invalidated(queryKeys.tasks())).toBe(true);
  });

  it("releases a dropped write once, also one that pauses only after the end failed", async () => {
    const held = deferred<unknown>();
    const sending = write("task", () => held.promise);
    await flush();
    const queued = vi.fn();
    void write("task", done, { settled: queued });
    const gate = deferred<undefined>();
    const late = vi.fn();
    const sent = vi.fn(done);
    // Outside the shared scope and still in its first steps when the end fails, offline.
    void write("comment", sent, { settled: late, gate: gate.promise, scoped: false });
    await flush();
    const offline = vi.spyOn(navigator, "onLine", "get");
    await failEnd(() => offline.mockReturnValue(false));
    expect(queued).toHaveBeenCalledTimes(1);
    expect(late).not.toHaveBeenCalled();

    gate.resolve(undefined);
    await flush();
    expect(late).toHaveBeenCalledTimes(1);

    offline.mockReturnValue(true);
    held.resolve(null);
    await sending;
    await reconnect();
    expect(queued).toHaveBeenCalledTimes(1);
    expect(late).toHaveBeenCalledTimes(1);
    expect(sent).not.toHaveBeenCalled();
  });

  it("releases nothing when the end goes through: the page leaves", async () => {
    const held = deferred<unknown>();
    void write("task", () => held.promise);
    await flush();
    const queued = vi.fn();
    void write("task", done, { settled: queued });
    await flush();

    await act(() => endGuestSession(client, makeAuth(), vi.fn()));
    await flush();

    expect(queued).not.toHaveBeenCalled();
  });
});
