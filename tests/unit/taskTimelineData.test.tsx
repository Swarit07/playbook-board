import {
  QueryClientProvider,
  useIsMutating,
  useMutation,
  type QueryClient,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissAllToasts, useToasts } from "../../src/components/toast/toastStore";
import { createQueryClient } from "../../src/lib/queryClient";
import { queryKeys } from "../../src/lib/queryKeys";
import { WRITE_TIMEOUT_MS } from "../../src/lib/withDeadline";
import {
  createFakeServer,
  deferred,
  failure,
  ok,
  RAW,
  type Call,
  type Result,
  type SubtaskRecord,
} from "./helpers/fakeServer";

const server = createFakeServer();
vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: server.client } }));

const { useSubtasks } = await import("../../src/features/task/data/useSubtasks");
const { useTaskComments } = await import("../../src/features/task/data/useComments");
const { useTaskActivity } = await import("../../src/features/task/data/useActivity");
const { MAX_PAGES, PAGE_SIZE } = await import("../../src/features/board/data/readAll");
const { taskMutationKey } = await import("../../src/features/board/data/mutationSupport");
const { useTaskSaveStatus } = await import("../../src/features/board/data/useTaskSaveStatus");
const { pendingDeletes } = await import("../../src/features/board/data/pendingDeletes");
const { useSaveError } = await import("../../src/features/board/data/saveFailures");
const { useSubtaskWrites } = await import("../../src/features/task/data/useSubtaskWrites");
const { useCommentWrites, useFailedCommentDraft, useFailedCommentDraftCount } =
  await import("../../src/features/task/data/useCommentWrites");

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T1 = uuid(1);
const T2 = uuid(2);
const A = uuid(101);
const B = uuid(102);
const C = uuid(103);
const D = uuid(104);

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const subtask = (
  id: string,
  taskId: string,
  title: string,
  position: number,
  done = false,
): SubtaskRecord => ({
  id,
  task_id: taskId,
  title,
  is_done: done,
  position,
  user_id: "guest-1",
  created_at: "2026-12-01T00:00:00Z",
});

function seed() {
  server.db.tasks.push({ id: T1 }, { id: T2 });
  server.db.subtasks.push(
    subtask(C, T1, "Write the copy", 3000),
    subtask(A, T1, "Draft the outline", 1000, true),
    subtask(B, T1, "Find the sources", 2000),
    subtask(D, T2, "Book the room", 1000),
  );
  server.db.comments.push(
    { id: uuid(202), task_id: T1, body: "Second", created_at: "2026-12-02T00:00:00Z" },
    { id: uuid(201), task_id: T1, body: "First", created_at: "2026-12-01T00:00:00Z" },
    { id: uuid(203), task_id: T2, body: "Elsewhere", created_at: "2026-12-01T00:00:00Z" },
  );
  server.db.task_activity.push(
    { id: 1, task_id: T1, kind: "created", detail: {}, created_at: "2026-12-01T00:00:00Z" },
    { id: 2, task_id: T1, kind: "subtask_added", detail: {}, created_at: "2026-12-02T00:00:00Z" },
    { id: 3, task_id: T1, kind: "subtask_added", detail: {}, created_at: "2026-12-02T00:00:00Z" },
    { id: 4, task_id: T2, kind: "created", detail: {}, created_at: "2026-12-01T00:00:00Z" },
  );
  client.setQueryData(queryKeys.tasks(), [{ id: T1 }, { id: T2 }]);
}

const reads = () => server.calls.filter((call) => call.op === "select");
const ids = (rows: readonly { id: string | number }[] | undefined) => (rows ?? []).map((r) => r.id);

/** Answers every request matching `match` with `answer`; the rest reach the database. */
function always(match: (call: Call) => boolean, answer: (call: Call) => Result | Promise<Result>) {
  server.state.intercept = (call) => (match(call) ? answer(call) : undefined);
}

beforeEach(() => {
  server.reset();
  client = createQueryClient();
  seed();
});

afterEach(() => {
  act(() => {
    dismissAllToasts();
  });
  vi.useRealTimers();
});

describe("reads", () => {
  it("load every subtask in one request, by task and in position order, with counts", async () => {
    const view = renderHook(() => useSubtasks(), { wrapper });
    await waitFor(() => {
      expect(view.result.current.isPending).toBe(false);
    });
    expect(ids(view.result.current.byTask.get(T1))).toEqual([A, B, C]);
    expect(ids(view.result.current.byTask.get(T2))).toEqual([D]);
    expect(view.result.current.progress.get(T1)).toEqual({ done: 1, total: 3 });
    expect(view.result.current.progress.get(T2)).toEqual({ done: 0, total: 1 });
    expect(view.result.current.error).toBeNull();
    expect(reads().map((r) => [r.table, r.columns, r.filters, r.count, r.limit])).toEqual([
      [
        "subtasks",
        "id, task_id, user_id, title, is_done, position, created_at",
        [],
        "exact",
        PAGE_SIZE,
      ],
    ]);
  });

  it("page through more subtasks than one request returns, by id after the last", async () => {
    const many = Array.from({ length: 2500 }, (_, i) => subtask(uuid(10_000 + i), T2, "Step", i));
    server.db.subtasks.push(...many);
    const view = renderHook(() => useSubtasks(), { wrapper });
    await waitFor(() => {
      expect(view.result.current.isPending).toBe(false);
    });
    expect(view.result.current.byTask.get(T2)).toHaveLength(2501);
    expect(view.result.current.byTask.get(T1)).toHaveLength(3);
    const pages = reads();
    expect(pages).toHaveLength(3);
    expect(pages.map((p) => p.filters.map((f) => f.op))).toEqual([[], ["gt"], ["gt"]]);
    expect(pages.every((p) => p.order?.column === "id" && p.limit === PAGE_SIZE)).toBe(true);
  });

  it("keep paging when the server returns fewer rows per request than were asked for", async () => {
    server.state.maxRows = 400;
    const many = Array.from({ length: 1500 }, (_, i) => subtask(uuid(10_000 + i), T2, "Step", i));
    server.db.subtasks.push(...many);
    const view = renderHook(() => useSubtasks(), { wrapper });
    await waitFor(() => {
      expect(view.result.current.isPending).toBe(false);
    });
    expect(view.result.current.byTask.get(T2)).toHaveLength(1501);
    expect(view.result.current.error).toBeNull();
  });

  it("page to an empty page when the first page comes back without a total", async () => {
    server.state.maxRows = 2;
    always(
      (call) => call.table === "subtasks" && call.op === "select",
      (call) => ({ ...server.commit(call), count: null }),
    );
    const view = renderHook(() => useSubtasks(), { wrapper });
    await waitFor(() => {
      expect(view.result.current.isPending).toBe(false);
    });
    expect(ids(view.result.current.byTask.get(T1))).toEqual([A, B, C]);
    expect(ids(view.result.current.byTask.get(T2))).toEqual([D]);
    expect(
      reads()
        .at(-1)
        ?.filters.map((f) => f.op),
    ).toEqual(["gt"]);
  });

  it("fail with fixed copy past the page ceiling, showing no partial list", async () => {
    let next = 0;
    always(
      (call) => call.table === "subtasks" && call.op === "select",
      () =>
        ok(Array.from({ length: PAGE_SIZE }, () => subtask(uuid(1_000_000 + next++), T1, "x", 1))),
    );
    const view = renderHook(() => useSubtasks(), { wrapper });
    await waitFor(
      () => {
        expect(view.result.current.error).not.toBeNull();
      },
      { timeout: 4000 },
    );
    expect(view.result.current.error?.message).toBe(
      "This board has more subtasks than can be loaded.",
    );
    expect(view.result.current.byTask.size).toBe(0);
    expect(view.result.current.progress.size).toBe(0);
    // One attempt and its one retry, each stopping at the ceiling.
    expect(reads().length).toBe(MAX_PAGES * 2);
  });

  it("fail whole when a page fails midway, with fixed copy and no partial list", async () => {
    server.db.subtasks.push(
      ...Array.from({ length: 1500 }, (_, i) => subtask(uuid(10_000 + i), T2, "Step", i)),
    );
    always(
      (call) => call.table === "subtasks" && call.filters.some((f) => f.op === "gt"),
      () => failure(503),
    );
    const view = renderHook(() => useSubtasks(), { wrapper });
    await waitFor(
      () => {
        expect(view.result.current.error).not.toBeNull();
      },
      { timeout: 4000 },
    );
    expect(view.result.current.error?.message).toBe(
      "Could not load the subtasks. Try again in a moment.",
    );
    expect(view.result.current.error?.message).not.toContain(RAW);
    expect(view.result.current.byTask.size).toBe(0);
  });

  it("fail a read whose page never answers within the deadline, with the connection copy", async () => {
    always(
      (call) => call.table === "subtasks" && call.op === "select",
      () => new Promise<Result>(() => undefined),
    );
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const view = renderHook(() => useSubtasks(), { wrapper });
    // The read, then its one retry a second later, each abandoned at the deadline.
    for (const step of [WRITE_TIMEOUT_MS, 1000, WRITE_TIMEOUT_MS, 1000]) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(step);
      });
    }
    vi.useRealTimers();
    await waitFor(() => {
      expect(view.result.current.error?.message).toBe(
        "Could not load the subtasks. Check your connection, then try again.",
      );
    });
    expect(reads().every((r) => r.signal?.aborted)).toBe(true);
  });

  it("abort a read's request when its fetch is cancelled", async () => {
    always(
      (call) => call.table === "comments" && call.op === "select",
      () => new Promise<Result>(() => undefined),
    );
    renderHook(() => useTaskComments(T1), { wrapper });
    await waitFor(() => {
      expect(reads()).toHaveLength(1);
    });
    expect(reads()[0]?.signal?.aborted).toBe(false);
    await act(async () => {
      await client.cancelQueries({ queryKey: queryKeys.taskComments(T1) });
    });
    expect(reads()[0]?.signal?.aborted).toBe(true);
  });

  it("load a task's comments oldest first, only for that task", async () => {
    const view = renderHook(() => useTaskComments(T1), { wrapper });
    await waitFor(() => {
      expect(view.result.current.isPending).toBe(false);
    });
    expect(view.result.current.comments.map((c) => c.body)).toEqual(["First", "Second"]);
    expect(reads().map((r) => [r.table, r.columns, r.filters])).toEqual([
      [
        "comments",
        "id, task_id, user_id, body, created_at",
        [{ column: "task_id", op: "eq", value: T1 }],
      ],
    ]);
  });

  it("load a task's activity newest first, same-instant rows newest id first", async () => {
    const view = renderHook(() => useTaskActivity(T1), { wrapper });
    await waitFor(() => {
      expect(view.result.current.isPending).toBe(false);
    });
    expect(ids(view.result.current.activity)).toEqual([3, 2, 1]);
    expect(reads().map((r) => [r.table, r.columns, r.filters])).toEqual([
      [
        "task_activity",
        "id, task_id, user_id, kind, detail, created_at",
        [{ column: "task_id", op: "eq", value: T1 }],
      ],
    ]);
  });

  it("map a failed comments or activity load to fixed copy, never the raw text", async () => {
    always(
      (call) => call.op === "select",
      () => failure(500, "XX000"),
    );
    const comments = renderHook(() => useTaskComments(T1), { wrapper });
    const activity = renderHook(() => useTaskActivity(T1), { wrapper });
    await waitFor(
      () => {
        expect(comments.result.current.error).not.toBeNull();
        expect(activity.result.current.error).not.toBeNull();
      },
      { timeout: 4000 },
    );
    expect(comments.result.current.error?.message).toBe(
      "Could not load the comments. Try again in a moment.",
    );
    expect(activity.result.current.error?.message).toBe(
      "Could not load the activity. Try again in a moment.",
    );
    expect(comments.result.current.comments).toEqual([]);
    expect(activity.result.current.activity).toEqual([]);
  });

  it("send nothing for comments or activity until a caller mounts them", async () => {
    const view = renderHook(
      () => ({
        subtasks: useSubtasks(),
        mutating: useIsMutating({ mutationKey: taskMutationKey }),
        save: useTaskSaveStatus(T1),
        toasts: useToasts(),
      }),
      { wrapper },
    );
    await waitFor(() => {
      expect(view.result.current.subtasks.isPending).toBe(false);
    });
    expect(reads().map((r) => r.table)).toEqual(["subtasks"]);
  });
});

function useBoard() {
  return {
    subtasks: useSubtasks(),
    writes: useSubtaskWrites(),
    activity: useTaskActivity(T1),
    toasts: useToasts(),
    saveT1: useTaskSaveStatus(T1),
    saveT2: useTaskSaveStatus(T2),
    drawerT1: useSaveError(T1),
    taskWrites: useIsMutating({ mutationKey: taskMutationKey }),
  };
}

async function mountBoard() {
  const view = renderHook(useBoard, { wrapper });
  await waitFor(() => {
    expect(view.result.current.subtasks.isPending).toBe(false);
    expect(view.result.current.activity.isPending).toBe(false);
  });
  server.calls.length = 0;
  return view;
}

type Board = Awaited<ReturnType<typeof mountBoard>>;

/** Waits until every write has settled and the refetches they started have landed. */
async function settled() {
  await waitFor(() => {
    expect(client.isMutating()).toBe(0);
    expect(client.isFetching()).toBe(0);
  });
}

const writes = (view: Board) => view.result.current.writes;
const shown = (view: Board, task = T1) => view.result.current.subtasks.byTask.get(task) ?? [];
const titles = (view: Board, task = T1) => shown(view, task).map((s) => s.title);
const shownRow = (view: Board, id: string) =>
  [...view.result.current.subtasks.byTask.values()].flat().find((s) => s.id === id);
const serverRow = (id: string) => server.db.subtasks.find((s) => s.id === id);
const toastText = (view: Board) => view.result.current.toasts.map((t) => t.message);
const lastToast = (view: Board) => view.result.current.toasts.at(-1);
const kinds = (view: Board) => view.result.current.activity.activity.map((a) => a.kind);
const serverKinds = () =>
  server.db.task_activity.filter((a) => a.task_id === T1).map((a) => a.kind);

/** Answers the first request matching `match` with `answer`; the rest reach the database. */
function once(match: (call: Call) => boolean, answer: (call: Call) => Result | Promise<Result>) {
  let used = false;
  server.state.intercept = (call) => {
    if (used || !match(call)) return undefined;
    used = true;
    return answer(call);
  };
}

const isWrite = (table: string, op: Call["op"]) => (call: Call) =>
  call.table === table && call.op === op;
const never = () => new Promise<Result>(() => undefined);

/**
 * From now on the subtasks list is never answered when read again, so the list shows only what
 * the writes themselves did: a rollback cannot hide behind a refetch.
 */
function holdListReads() {
  const before = server.state.intercept;
  server.state.intercept = (call) =>
    call.table === "subtasks" && call.op === "select" && call.filters.length === 0
      ? never()
      : before(call);
}

/** Waits until every write has settled, whatever the reads are doing. */
async function writesDone() {
  await waitFor(() => {
    expect(client.isMutating()).toBe(0);
  });
}

/** Runs `act` with a request held past the write deadline, then returns to real timers. */
async function timeOut(run: () => void) {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  act(run);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS);
  });
  vi.useRealTimers();
}

describe("subtask writes", () => {
  it("add one subtask at the end of its task, with the browser's id and never user_id", async () => {
    const view = await mountBoard();
    let sent = "";
    act(() => {
      sent = writes(view).add(T1, "  Check the facts  ");
    });
    expect(sent).toBe("sent");
    await waitFor(() => {
      expect(titles(view).at(-1)).toBe("Check the facts");
    });
    await settled();
    const [insert, ...rest] = server.writes();
    expect(rest).toEqual([]);
    expect(insert?.table).toBe("subtasks");
    expect(insert?.values).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
      task_id: T1,
      title: "Check the facts",
      position: 4000,
    });
    expect(serverRow(shown(view).at(-1)?.id ?? "")?.title).toBe("Check the facts");
    await waitFor(() => {
      expect(kinds(view)[0]).toBe("subtask_added");
    });
  });

  it("refuse a title the database cannot store, sending nothing", async () => {
    const view = await mountBoard();
    const results: string[] = [];
    act(() => {
      results.push(writes(view).add(T1, "Null\u0000byte"));
      results.push(writes(view).rename(T1, B, "Lone \uD800 surrogate"));
    });
    expect(results).toEqual(["unsavable", "unsavable"]);
    await settled();
    expect(server.calls).toEqual([]);
    expect(view.result.current.toasts).toEqual([]);
  });

  it("refuse an add that is blank, too long or not for a task, sending nothing", async () => {
    const view = await mountBoard();
    const results: string[] = [];
    act(() => {
      results.push(writes(view).add(T1, "   "));
      results.push(writes(view).add(T1, "x".repeat(201)));
      results.push(writes(view).add("not-a-task", "Fine"));
    });
    expect(results).toEqual(["refused", "refused", "refused"]);
    expect(writes(view).add(T1, "😀".repeat(200))).toBe("sent");
    await settled();
    expect(server.writes()).toHaveLength(1);
  });

  it("toggle sends only is_done for that one row, and the trigger's activity is refetched", async () => {
    const view = await mountBoard();
    act(() => {
      writes(view).toggle(T1, B, true);
    });
    await waitFor(() => {
      expect(shownRow(view, B)?.is_done).toBe(true);
    });
    await settled();
    expect(server.writes().map((w) => [w.op, w.values, w.filters, w.returning])).toEqual([
      [
        "update",
        { is_done: true },
        [
          { column: "id", op: "eq", value: B },
          { column: "task_id", op: "eq", value: T1 },
        ],
        "id",
      ],
    ]);
    await waitFor(() => {
      expect(kinds(view)[0]).toBe("subtask_checked");
    });
  });

  it("rename sends only the trimmed title for that one row; blank or too long is refused", async () => {
    const view = await mountBoard();
    const results: string[] = [];
    act(() => {
      results.push(writes(view).rename(T1, B, "  Find better sources "));
      results.push(writes(view).rename(T1, C, " "));
      results.push(writes(view).rename(T1, C, "y".repeat(201)));
    });
    expect(results).toEqual(["sent", "refused", "refused"]);
    await settled();
    expect(server.writes().map((w) => [w.values, w.filters[0]?.value])).toEqual([
      [{ title: "Find better sources" }, B],
    ]);
    expect(titles(view)).toEqual(["Draft the outline", "Find better sources", "Write the copy"]);
  });

  it("remove deletes that one row by id and task, and the trigger's activity is refetched", async () => {
    const view = await mountBoard();
    act(() => {
      writes(view).remove(T1, C);
    });
    await waitFor(() => {
      expect(titles(view)).toEqual(["Draft the outline", "Find the sources"]);
    });
    await settled();
    expect(server.writes().map((w) => [w.op, w.filters])).toEqual([
      [
        "delete",
        [
          { column: "id", op: "eq", value: C },
          { column: "task_id", op: "eq", value: T1 },
        ],
      ],
    ]);
    expect(serverRow(C)).toBeUndefined();
    await waitFor(() => {
      expect(kinds(view)[0]).toBe("subtask_removed");
    });
  });

  it("a remove that matches no row counts as done, quietly", async () => {
    const view = await mountBoard();
    server.db.subtasks = server.db.subtasks.filter((s) => s.id !== C);
    act(() => {
      writes(view).remove(T1, C);
    });
    await settled();
    expect(shownRow(view, C)).toBeUndefined();
    expect(view.result.current.toasts).toEqual([]);
  });
});

describe("a subtask write cannot touch a row the user did not act on", () => {
  const X = uuid(199);

  it("PF: a row this tab has not loaded, or another task's row, gets nothing sent", async () => {
    const view = await mountBoard();
    server.db.subtasks.push(subtask(X, T1, "Added elsewhere", 4000));
    act(() => {
      writes(view).toggle(T1, X, true);
      writes(view).rename(T1, X, "Mine now");
      writes(view).remove(T1, X);
      writes(view).toggle(T2, A, false);
      writes(view).rename(T2, B, "Wrong task");
      writes(view).remove(T2, C);
    });
    await settled();
    expect(server.calls).toEqual([]);
    expect(serverRow(X)).toEqual(subtask(X, T1, "Added elsewhere", 4000));
  });

  it("PE: a row another tab added is left exactly as it was by every write", async () => {
    const view = await mountBoard();
    server.db.subtasks.push(subtask(X, T1, "Added elsewhere", 2500, true));
    act(() => {
      writes(view).add(T1, "New here");
    });
    await settled();
    act(() => {
      writes(view).toggle(T1, A, false);
      writes(view).rename(T1, B, "Renamed here");
      writes(view).remove(T1, C);
    });
    await settled();
    expect(serverRow(X)).toEqual(subtask(X, T1, "Added elsewhere", 2500, true));
    expect(server.writes().every((w) => !w.filters.some((f) => f.value === X))).toBe(true);
  });

  it("a toggle never overwrites a title another tab changed", async () => {
    const view = await mountBoard();
    const row = serverRow(A);
    if (row) row.title = "Renamed elsewhere";
    act(() => {
      writes(view).toggle(T1, A, false);
    });
    await settled();
    expect(serverRow(A)).toMatchObject({ title: "Renamed elsewhere", is_done: false });
  });

  it("S3: writes from one stale render, in one tick, each touch only their own row and column", async () => {
    const view = await mountBoard();
    act(() => {
      writes(view).toggle(T1, A, false);
      writes(view).rename(T1, B, "Renamed");
    });
    await settled();
    expect(server.writes().map((w) => [w.filters[0]?.value, w.values])).toEqual([
      [A, { is_done: false }],
      [B, { title: "Renamed" }],
    ]);
    expect(serverRow(C)).toEqual(subtask(C, T1, "Write the copy", 3000));
    expect(serverRow(D)).toEqual(subtask(D, T2, "Book the room", 1000));
  });

  it("S4: a Retry after another tab's changes sends only the field this tab changed", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "update"), () => failure(503));
    act(() => {
      writes(view).toggle(T1, B, true);
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    const row = serverRow(B);
    if (row) row.title = "Renamed elsewhere";
    server.db.subtasks.push(subtask(X, T1, "Added elsewhere", 4000));
    await settled();
    server.calls.length = 0;
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(server.writes().map((w) => [w.filters[0]?.value, w.values])).toEqual([
      [B, { is_done: true }],
    ]);
    expect(serverRow(B)).toMatchObject({ title: "Renamed elsewhere", is_done: true });
    expect(serverRow(X)).toEqual(subtask(X, T1, "Added elsewhere", 4000));
  });
});

describe("subtask write failures", () => {
  it("a failed toggle undoes only is_done, keeping a later rename of the same row", async () => {
    const view = await mountBoard();
    const held = deferred<Result>();
    once(isWrite("subtasks", "update"), () => held.promise);
    holdListReads();
    act(() => {
      writes(view).toggle(T1, A, false);
    });
    await waitFor(() => {
      expect(shownRow(view, A)?.is_done).toBe(false);
    });
    act(() => {
      writes(view).rename(T1, A, "Outline, again");
    });
    held.resolve(failure(503));
    await writesDone();
    expect(shownRow(view, A)).toMatchObject({ is_done: true, title: "Outline, again" });
    expect(toastText(view)).toEqual([
      "Could not save the change to the subtask. Retry in a moment.",
    ]);
  });

  it("a failure a later change of the same field has overtaken is silent and keeps that change", async () => {
    const view = await mountBoard();
    const held = deferred<Result>();
    once(isWrite("subtasks", "update"), () => held.promise);
    act(() => {
      writes(view).rename(T1, B, "One");
    });
    await waitFor(() => {
      expect(shownRow(view, B)?.title).toBe("One");
    });
    act(() => {
      writes(view).rename(T1, B, "Two");
    });
    await waitFor(() => {
      expect(shownRow(view, B)?.title).toBe("Two");
    });
    held.resolve(failure(503));
    await settled();
    expect(view.result.current.toasts).toEqual([]);
    expect(shownRow(view, B)?.title).toBe("Two");
    expect(serverRow(B)?.title).toBe("Two");
  });

  it("a timeout shows the connection copy, rolls back, and Retry sends the same value", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "update"), never);
    await timeOut(() => {
      writes(view).rename(T1, B, "Secret plan");
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    await settled();
    expect(toastText(view)).toEqual([
      "Could not save the change to the subtask. Check your connection and retry.",
    ]);
    expect(shownRow(view, B)?.title).toBe("Find the sources");
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(serverRow(B)?.title).toBe("Secret plan");
    expect(shownRow(view, B)?.title).toBe("Secret plan");
  });

  it("a toggle that committed but timed out converges on Retry, with one activity row", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "update"), (call) => {
      server.commit(call);
      return never();
    });
    await timeOut(() => {
      writes(view).toggle(T1, B, true);
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    await settled();
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(serverRow(B)?.is_done).toBe(true);
    expect(shownRow(view, B)?.is_done).toBe(true);
    expect(serverKinds().filter((k) => k === "subtask_checked")).toHaveLength(1);
  });

  it("a toggle or rename of a row deleted elsewhere says so once, with no Retry, and drops it", async () => {
    const view = await mountBoard();
    server.db.subtasks = server.db.subtasks.filter((s) => s.id !== B);
    act(() => {
      writes(view).toggle(T1, B, true);
      writes(view).rename(T1, B, "Too late");
    });
    await settled();
    expect(toastText(view)).toEqual(["This subtask no longer exists."]);
    expect(lastToast(view)?.action).toBeUndefined();
    expect(shownRow(view, B)).toBeUndefined();
  });

  it("an old toggle Retry sends nothing once a later toggle of that row has saved", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "update"), () => failure(503));
    act(() => {
      writes(view).toggle(T1, B, true);
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    await settled();
    const oldRetry = lastToast(view)?.action?.onAction;
    act(() => {
      writes(view).toggle(T1, B, true);
    });
    await settled();
    act(() => {
      writes(view).toggle(T1, B, false);
    });
    await settled();
    server.calls.length = 0;
    act(() => {
      oldRetry?.();
    });
    await settled();
    expect(server.writes()).toEqual([]);
    expect(serverRow(B)?.is_done).toBe(false);
  });

  it("a failed remove puts the row back as it was, and Retry removes it", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "delete"), () => failure(503));
    holdListReads();
    act(() => {
      writes(view).remove(T1, C);
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    await writesDone();
    expect(shownRow(view, C)).toEqual(subtask(C, T1, "Write the copy", 3000));
    expect(toastText(view)).toEqual(["Could not remove the subtask. Retry in a moment."]);
    server.state.intercept = () => undefined;
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(serverRow(C)).toBeUndefined();
    expect(shownRow(view, C)).toBeUndefined();
  });

  it("an old remove Retry sends nothing once the row was removed again", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "delete"), () => failure(503));
    act(() => {
      writes(view).remove(T1, C);
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    await settled();
    const oldRetry = lastToast(view)?.action?.onAction;
    act(() => {
      writes(view).remove(T1, C);
    });
    await settled();
    server.calls.length = 0;
    act(() => {
      oldRetry?.();
    });
    await settled();
    expect(server.writes()).toEqual([]);
  });

  it("a failed add leaves the list, and Retry sends the same row", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "insert"), () => failure(503));
    act(() => {
      writes(view).add(T1, "Private step");
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    await settled();
    expect(titles(view)).not.toContain("Private step");
    expect(toastText(view)).toEqual(["Could not add the subtask. Retry in a moment."]);
    const first = server.writes()[0]?.values;
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(server.writes().map((w) => w.values)).toEqual([first, first]);
    expect(titles(view).at(-1)).toBe("Private step");
    expect(server.db.subtasks.filter((s) => s.title === "Private step")).toHaveLength(1);
  });

  it("an add that committed but timed out is listed by the refetch, and its Retry sends nothing", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "insert"), (call) => {
      server.commit(call);
      return never();
    });
    await timeOut(() => {
      writes(view).add(T1, "Saved anyway");
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    await settled();
    expect(titles(view).at(-1)).toBe("Saved anyway");
    server.calls.length = 0;
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(server.writes()).toEqual([]);
    expect(server.db.subtasks.filter((s) => s.title === "Saved anyway")).toHaveLength(1);
  });

  it("an add Retry sent before the refetch lists the row reads the duplicate back as saved", async () => {
    const view = await mountBoard();
    let inserted = false;
    let holdList = true;
    server.state.intercept = (call) => {
      if (isWrite("subtasks", "insert")(call) && !inserted) {
        inserted = true;
        server.commit(call);
        return failure(503);
      }
      if (call.table === "subtasks" && call.op === "select" && call.filters.length === 0) {
        return holdList ? never() : undefined;
      }
      return undefined;
    };
    act(() => {
      writes(view).add(T1, "Saved anyway");
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    holdList = false;
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(server.writes().map((w) => w.op)).toEqual(["insert", "insert"]);
    expect(server.db.subtasks.filter((s) => s.title === "Saved anyway")).toHaveLength(1);
    // Retry closes its failure in the toast and the drawer alike.
    expect(view.result.current.toasts).toHaveLength(0);
    expect(titles(view).at(-1)).toBe("Saved anyway");
  });

  it("an old add Retry sends nothing once the added row was removed", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "insert"), (call) => {
      server.commit(call);
      return never();
    });
    await timeOut(() => {
      writes(view).add(T1, "Saved anyway");
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    await settled();
    const oldRetry = lastToast(view)?.action?.onAction;
    const added = shown(view).at(-1)?.id ?? "";
    act(() => {
      writes(view).remove(T1, added);
    });
    await settled();
    server.calls.length = 0;
    act(() => {
      oldRetry?.();
    });
    await settled();
    expect(server.writes()).toEqual([]);
    expect(serverRow(added)).toBeUndefined();
  });

  it("an add whose duplicate id cannot be read back is reported, with no Retry", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "insert"), () => failure(409, "23505"));
    act(() => {
      writes(view).add(T1, "Taken id");
    });
    await settled();
    expect(toastText(view)).toEqual([
      "Could not add the subtask. Reload the page, then try again.",
    ]);
    expect(lastToast(view)?.action).toBeUndefined();
    expect(titles(view)).not.toContain("Taken id");
  });

  it("an add a remove of the new row has overtaken fails quietly", async () => {
    const view = await mountBoard();
    const held = deferred<Result>();
    once(isWrite("subtasks", "insert"), () => held.promise);
    act(() => {
      writes(view).add(T1, "Short-lived");
    });
    await waitFor(() => {
      expect(titles(view).at(-1)).toBe("Short-lived");
    });
    const added = shown(view).at(-1)?.id ?? "";
    act(() => {
      writes(view).remove(T1, added);
    });
    held.resolve(failure(503));
    await settled();
    expect(view.result.current.toasts).toEqual([]);
    expect(shownRow(view, added)).toBeUndefined();
  });

  it("the first of two removes of one row in one tick fails quietly", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "delete"), () => failure(503));
    act(() => {
      writes(view).remove(T1, C);
      writes(view).remove(T1, C);
    });
    await settled();
    expect(view.result.current.toasts).toEqual([]);
    expect(serverRow(C)).toBeUndefined();
  });

  it("only the latest of two failed removes of one row can be retried", async () => {
    const view = await mountBoard();
    server.state.intercept = (call) =>
      isWrite("subtasks", "delete")(call) ? failure(503) : undefined;
    act(() => {
      writes(view).remove(T1, C);
    });
    await waitFor(() => {
      expect(view.result.current.toasts).toHaveLength(1);
    });
    await settled();
    const firstRetry = lastToast(view)?.action?.onAction;
    act(() => {
      writes(view).remove(T1, C);
    });
    // The second remove closes the first one's failure, toast included, and fails on its own.
    await waitFor(() => {
      expect(view.result.current.toasts).toHaveLength(1);
      expect(lastToast(view)?.action?.onAction).not.toBe(firstRetry);
    });
    await settled();
    server.state.intercept = () => undefined;
    server.calls.length = 0;
    act(() => {
      firstRetry?.();
    });
    await settled();
    expect(server.writes()).toEqual([]);
    expect(serverRow(C)).toBeDefined();
  });

  it("toggle or rename to what the row already shows sends nothing", async () => {
    const view = await mountBoard();
    let renamed = "";
    act(() => {
      writes(view).toggle(T1, A, true);
      renamed = writes(view).rename(T1, B, " Find the sources ");
    });
    expect(renamed).toBe("sent");
    await settled();
    expect(server.calls).toEqual([]);
  });

  it("failures while the task waits to be deleted show no toast", async () => {
    const E = uuid(105);
    server.db.subtasks.push(subtask(E, T1, "Tidy up", 4000));
    const view = await mountBoard();
    server.db.subtasks = server.db.subtasks.filter((s) => s.id !== B && s.id !== E);
    const gate = deferred<undefined>();
    server.state.intercept = (call) => {
      if (call.op === "select") return undefined;
      const gone = call.filters.some((f) => f.value === B || f.value === E);
      return gate.promise.then(() => (gone ? server.commit(call) : failure(503)));
    };
    act(() => {
      writes(view).add(T1, "New");
      writes(view).toggle(T1, B, true);
      writes(view).rename(T1, A, "Renamed");
      writes(view).remove(T1, C);
      writes(view).move(T1, A, 6000);
      writes(view).move(T1, E, 500);
    });
    pendingDeletes(client).set(T1, { phase: "sending" });
    gate.resolve(undefined);
    await settled();
    expect(server.writes()).toHaveLength(6);
    expect(view.result.current.toasts).toEqual([]);
    pendingDeletes(client).remove(T1);
  });

  it("an add to a task deleted elsewhere says the task is gone, with no Retry", async () => {
    const view = await mountBoard();
    server.db.tasks = server.db.tasks.filter((t) => t.id !== T1);
    act(() => {
      writes(view).add(T1, "Too late");
    });
    await settled();
    expect(toastText(view)).toEqual(["This task no longer exists."]);
    expect(lastToast(view)?.action).toBeUndefined();
    expect(client.getQueryState(queryKeys.tasks())?.isInvalidated).toBe(true);
  });

  it("no failure toast shows a title or the raw database text", async () => {
    const view = await mountBoard();
    server.state.intercept = (call) => (call.op === "select" ? undefined : failure(500, "XX000"));
    act(() => {
      writes(view).add(T1, "Private step");
      writes(view).rename(T1, B, "Private title");
      writes(view).remove(T1, C);
    });
    await settled();
    const text = toastText(view).join(" ");
    expect(text).not.toMatch(/Private|sources|copy|raw database/);
    expect(text).not.toContain(RAW);
  });
});

describe("subtask write guards and ordering", () => {
  /** One failed add, toggle, remove and move, and the Retry each one offers. */
  async function failEach(view: Board) {
    const retries: ((() => void) | undefined)[] = [];
    const steps: [Call["op"], () => void][] = [
      ["insert", () => writes(view).add(T1, "New")],
      [
        "update",
        () => {
          writes(view).toggle(T1, B, true);
        },
      ],
      [
        "delete",
        () => {
          writes(view).remove(T1, C);
        },
      ],
      [
        "update",
        () => {
          writes(view).move(T1, A, 5000);
        },
      ],
    ];
    for (const [op, run] of steps) {
      once(isWrite("subtasks", op), () => failure(503));
      act(run);
      await waitFor(() => {
        expect(lastToast(view)?.action).toBeDefined();
      });
      await settled();
      retries.push(lastToast(view)?.action?.onAction);
      act(() => {
        dismissAllToasts();
      });
    }
    server.calls.length = 0;
    return retries;
  }

  it("refuse every write, and every Retry, for a task waiting to be deleted", async () => {
    const view = await mountBoard();
    const retries = await failEach(view);
    pendingDeletes(client).set(T1, { phase: "sending" });
    server.calls.length = 0;
    let added = "";
    act(() => {
      added = writes(view).add(T1, "New");
      writes(view).toggle(T1, A, false);
      writes(view).rename(T1, A, "Renamed");
      writes(view).remove(T1, A);
      writes(view).move(T1, C, 1500);
      for (const retry of retries) retry?.();
    });
    await settled();
    expect(added).toBe("refused");
    expect(server.calls).toEqual([]);
    pendingDeletes(client).remove(T1);
  });

  it("send nothing, and no Retry, while the subtasks have not loaded", async () => {
    const view = await mountBoard();
    const retries = await failEach(view);
    view.unmount();
    client.removeQueries({ queryKey: queryKeys.subtasks() });
    const bare = renderHook(() => useSubtaskWrites(), { wrapper });
    server.calls.length = 0;
    let added = "";
    act(() => {
      added = bare.result.current.add(T1, "New");
      bare.result.current.toggle(T1, A, false);
      bare.result.current.remove(T1, A);
      bare.result.current.move(T1, C, 1500);
      for (const retry of retries) retry?.();
    });
    await settled();
    expect(added).toBe("refused");
    expect(server.calls).toEqual([]);
  });

  it("wait behind an earlier task write, and light only their task's save indicator", async () => {
    const view = await mountBoard();
    const held = deferred<undefined>();
    const earlier = renderHook(
      () =>
        useMutation({
          mutationKey: [...taskMutationKey, "earlier"],
          mutationFn: () => held.promise,
        }),
      { wrapper },
    );
    act(() => {
      earlier.result.current.mutate();
    });
    act(() => {
      writes(view).toggle(T1, B, true);
    });
    await waitFor(() => {
      expect(view.result.current.saveT1).toBe("saving");
    });
    expect(view.result.current.saveT2).toBe("idle");
    expect(view.result.current.taskWrites).toBe(2);
    expect(server.writes()).toEqual([]);
    held.resolve(undefined);
    await settled();
    expect(server.writes()).toHaveLength(1);
    expect(serverRow(B)?.is_done).toBe(true);
  });
});

describe("subtask moves", () => {
  const X = uuid(199);
  /** A, then B a hair after it, then C: no midpoint is left between A and B. */
  function crowd() {
    const [a, b] = [serverRow(A), serverRow(B)];
    if (a && b) {
      a.position = 1000;
      b.position = 1000 + 1e-7;
    }
  }
  const between = 1000 + 5e-8;
  const order = (view: Board) => shown(view).map((s) => s.id);
  const sent = () => server.writes().map((w) => [w.filters[0]?.value, w.values]);

  it("send only the moved row's position, and record no activity", async () => {
    const view = await mountBoard();
    act(() => {
      writes(view).move(T1, C, 1500);
    });
    await waitFor(() => {
      expect(order(view)).toEqual([A, C, B]);
    });
    await settled();
    expect(server.writes().map((w) => [w.values, w.filters, w.returning])).toEqual([
      [
        { position: 1500 },
        [
          { column: "id", op: "eq", value: C },
          { column: "task_id", op: "eq", value: T1 },
        ],
        "id",
      ],
    ]);
    expect(serverKinds()).toEqual(["created", "subtask_added", "subtask_added"]);
  });

  it("refuse a position that is not finite, a row not loaded, another task's row, or no change", async () => {
    const view = await mountBoard();
    server.db.subtasks.push(subtask(X, T1, "Added elsewhere", 4000));
    act(() => {
      writes(view).move(T1, C, Number.NaN);
      writes(view).move(T1, C, Number.POSITIVE_INFINITY);
      writes(view).move(T1, X, 1500);
      writes(view).move(T2, C, 1500);
      writes(view).move(T1, C, 3000);
    });
    await settled();
    expect(server.calls).toEqual([]);
  });

  it("re-space a crowded list: positions only, this task's loaded rows only, sent together", async () => {
    crowd();
    const view = await mountBoard();
    server.db.subtasks.push(subtask(X, T1, "Added elsewhere", between, true));
    const others = structuredClone(server.db.subtasks.filter((s) => s.id === X || s.id === D));
    const held = deferred<undefined>();
    server.state.intercept = (call) =>
      isWrite("subtasks", "update")(call) && call.filters[0]?.value === C
        ? held.promise.then(() => server.commit(call))
        : undefined;
    act(() => {
      writes(view).move(T1, C, between);
    });
    // Both updates are sent before the first answers.
    await waitFor(() => {
      expect(server.writes()).toHaveLength(2);
    });
    held.resolve(undefined);
    await settled();
    expect(sent()).toEqual([
      [C, { position: 2000 }],
      [B, { position: 3000 }],
    ]);
    expect(server.db.subtasks.filter((s) => s.id === X || s.id === D)).toEqual(others);
    expect(serverRow(A)).toEqual(subtask(A, T1, "Draft the outline", 1000, true));
    expect(serverRow(B)).toEqual(subtask(B, T1, "Find the sources", 3000));
    expect(serverRow(C)).toEqual(subtask(C, T1, "Write the copy", 2000));
  });

  it("plan the second of two moves in one tick against the first", async () => {
    const view = await mountBoard();
    act(() => {
      writes(view).move(T1, C, between);
      writes(view).move(T1, B, 1000 + 2.5e-8);
    });
    await settled();
    expect(sent()).toEqual([
      [C, { position: between }],
      [B, { position: 2000 }],
      [C, { position: 3000 }],
    ]);
    expect(order(view)).toEqual([A, B, C]);
  });

  it("a failed re-space restores its rows, refetches once the writes after it settle, and Retry plans again", async () => {
    crowd();
    const view = await mountBoard();
    const later = deferred<undefined>();
    let failed = false;
    server.state.intercept = (call) => {
      if (isWrite("subtasks", "update")(call) && call.filters[0]?.value === B && !failed) {
        failed = true;
        return failure(503);
      }
      if (isWrite("subtasks", "update")(call) && call.filters[0]?.value === A) {
        return later.promise.then(() => server.commit(call));
      }
      return undefined;
    };
    const listReads = () =>
      server.calls.filter((c) => c.table === "subtasks" && c.op === "select" && !c.filters.length);
    act(() => {
      writes(view).move(T1, C, between);
      writes(view).rename(T1, A, "Outline, again");
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    expect(toastText(view)).toEqual(["Could not move the subtask. Retry in a moment."]);
    // The rename still holds its write, so the list is not read between the two: it shows the
    // move undone until the rename settles.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(listReads()).toEqual([]);
    expect(shownRow(view, C)?.position).toBe(3000);
    later.resolve(undefined);
    await settled();
    // Then the list shows what the server holds: the moved row was saved, its neighbour was not.
    expect(listReads()).toHaveLength(1);
    expect(shownRow(view, C)?.position).toBe(2000);
    expect(shownRow(view, B)?.position).toBe(1000 + 1e-7);
    server.calls.length = 0;
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(sent()).toEqual([
      [C, { position: 2000 }],
      [B, { position: 3000 }],
    ]);
    expect(order(view)).toEqual([A, C, B]);
    expect(serverRow(A)?.title).toBe("Outline, again");
  });

  it("a failed re-space leaves a neighbour that a later move has placed", async () => {
    crowd();
    const view = await mountBoard();
    const held = deferred<Result>();
    let holdList = false;
    server.state.intercept = (call) => {
      if (isWrite("subtasks", "update")(call) && call.filters[0]?.value === C) {
        return held.promise;
      }
      if (call.table === "subtasks" && call.op === "select" && holdList) return never();
      return undefined;
    };
    act(() => {
      writes(view).move(T1, C, between);
    });
    await waitFor(() => {
      expect(shownRow(view, B)?.position).toBe(3000);
    });
    act(() => {
      writes(view).move(T1, B, 500);
    });
    await waitFor(() => {
      expect(shownRow(view, B)?.position).toBe(500);
    });
    holdList = true;
    held.resolve(failure(503));
    await waitFor(() => {
      expect(shownRow(view, C)?.position).toBe(3000);
    });
    expect(shownRow(view, B)?.position).toBe(500);
  });

  it("a failed re-space puts each row it moved back, before any refetch lands", async () => {
    crowd();
    const view = await mountBoard();
    server.state.intercept = (call) =>
      isWrite("subtasks", "update")(call) ? failure(503) : undefined;
    holdListReads();
    act(() => {
      writes(view).move(T1, C, between);
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    await writesDone();
    expect(shownRow(view, C)?.position).toBe(3000);
    expect(shownRow(view, B)?.position).toBe(1000 + 1e-7);
  });

  it("a move of a row that a re-space in the same tick also placed still reports its failure", async () => {
    crowd();
    const view = await mountBoard();
    server.state.intercept = (call) =>
      isWrite("subtasks", "update")(call) &&
      call.filters[0]?.value === B &&
      (call.values as { position?: number }).position === 500
        ? failure(503)
        : undefined;
    act(() => {
      writes(view).move(T1, C, between);
      writes(view).move(T1, B, 500);
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    expect(toastText(view)).toEqual(["Could not move the subtask. Retry in a moment."]);
    await settled();
    expect(serverRow(B)?.position).toBe(3000);
    expect(order(view)).toEqual([A, C, B]);
  });

  it("a failed move a later move of the same row has overtaken is silent", async () => {
    const view = await mountBoard();
    const held = deferred<Result>();
    once(isWrite("subtasks", "update"), () => held.promise);
    act(() => {
      writes(view).move(T1, C, 1500);
    });
    await waitFor(() => {
      expect(order(view)).toEqual([A, C, B]);
    });
    act(() => {
      writes(view).move(T1, C, 500);
    });
    held.resolve(failure(503));
    await settled();
    expect(view.result.current.toasts).toEqual([]);
    expect(order(view)).toEqual([C, A, B]);
  });

  it("two queued moves of a row deleted elsewhere say so once", async () => {
    const view = await mountBoard();
    server.db.subtasks = server.db.subtasks.filter((s) => s.id !== C);
    const held = deferred<undefined>();
    server.state.intercept = (call) =>
      isWrite("subtasks", "update")(call)
        ? held.promise.then(() => server.commit(call))
        : undefined;
    act(() => {
      writes(view).move(T1, C, 1500);
    });
    await waitFor(() => {
      expect(order(view)).toEqual([A, C, B]);
    });
    act(() => {
      writes(view).move(T1, C, 500);
    });
    held.resolve(undefined);
    await settled();
    expect(toastText(view)).toEqual(["This subtask no longer exists."]);
  });

  it("a move of a row deleted elsewhere says so, with no Retry, and drops it", async () => {
    const view = await mountBoard();
    server.db.subtasks = server.db.subtasks.filter((s) => s.id !== C);
    holdListReads();
    act(() => {
      writes(view).move(T1, C, 1500);
    });
    await writesDone();
    expect(toastText(view)).toEqual(["This subtask no longer exists."]);
    expect(lastToast(view)?.action).toBeUndefined();
    expect(shownRow(view, C)).toBeUndefined();
  });

  it("a neighbour deleted elsewhere during a re-space is not a failure", async () => {
    crowd();
    const view = await mountBoard();
    server.db.subtasks = server.db.subtasks.filter((s) => s.id !== B);
    act(() => {
      writes(view).move(T1, C, between);
    });
    await settled();
    expect(view.result.current.toasts).toEqual([]);
    expect(order(view)).toEqual([A, C]);
  });

  it("a move that committed but timed out converges on Retry", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "update"), (call) => {
      server.commit(call);
      return never();
    });
    await timeOut(() => {
      writes(view).move(T1, C, 1500);
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    await settled();
    expect(toastText(view)).toEqual([
      "Could not move the subtask. Check your connection and retry.",
    ]);
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(serverRow(C)?.position).toBe(1500);
    expect(order(view)).toEqual([A, C, B]);
  });

  async function failMoveThen(view: Board, elsewhere: () => void) {
    once(isWrite("subtasks", "update"), () => failure(503));
    act(() => {
      writes(view).move(T1, C, 1500);
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    await settled();
    elsewhere();
    await act(async () => {
      await client.invalidateQueries({ queryKey: queryKeys.subtasks() });
    });
    server.calls.length = 0;
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
  }

  it("a move Retry places the row between the same neighbours as the list is now", async () => {
    const view = await mountBoard();
    await failMoveThen(view, () => {
      for (const [id, position] of [
        [A, 5000],
        [B, 6000],
        [C, 7000],
      ] as const) {
        const row = serverRow(id);
        if (row) row.position = position;
      }
    });
    expect(sent()).toEqual([[C, { position: 5500 }]]);
    expect(order(view)).toEqual([A, C, B]);
  });

  it("a move Retry whose neighbour is gone keeps the place it had in the list", async () => {
    const view = await mountBoard();
    await failMoveThen(view, () => {
      server.db.subtasks = server.db.subtasks.filter((s) => s.id !== B);
      const row = serverRow(A);
      if (row) row.position = 5000;
    });
    expect(sent()).toEqual([[C, { position: 6000 }]]);
    expect(order(view)).toEqual([A, C]);
  });

  it("an old move Retry sends nothing once the row was moved again", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "update"), () => failure(503));
    act(() => {
      writes(view).move(T1, C, 1500);
    });
    await waitFor(() => {
      expect(lastToast(view)?.action).toBeDefined();
    });
    await settled();
    const oldRetry = lastToast(view)?.action?.onAction;
    act(() => {
      writes(view).move(T1, C, 500);
    });
    await settled();
    server.calls.length = 0;
    act(() => {
      oldRetry?.();
    });
    await settled();
    expect(server.writes()).toEqual([]);
    expect(serverRow(C)?.position).toBe(500);
  });
});

describe("comment send", () => {
  const BODY = "A private thought, two lines\nlong";

  function useDrawer() {
    return {
      comments: useTaskComments(T1),
      activity: useTaskActivity(T1),
      writes: useCommentWrites(),
      draft: useFailedCommentDraft(T1),
      unsent: useFailedCommentDraftCount(),
      toasts: useToasts(),
      saveT1: useTaskSaveStatus(T1),
    };
  }

  async function open() {
    const view = renderHook(useDrawer, { wrapper });
    await waitFor(() => {
      expect(view.result.current.comments.isPending).toBe(false);
      expect(view.result.current.activity.isPending).toBe(false);
    });
    server.calls.length = 0;
    return view;
  }

  type Drawer = Awaited<ReturnType<typeof open>>;
  const bodies = (view: Drawer) => view.result.current.comments.comments.map((c) => c.body);
  const toastsOf = (view: Drawer) => view.result.current.toasts;
  const serverBodies = () => server.db.comments.filter((c) => c.task_id === T1).map((c) => c.body);
  const send = (view: Drawer, body = BODY) => {
    let sent = "";
    act(() => {
      sent = view.result.current.writes.send(T1, body);
    });
    return sent;
  };
  async function failOnce(view: Drawer) {
    once(isWrite("comments", "insert"), () => failure(503));
    send(view);
    await waitFor(() => {
      expect(view.result.current.draft).not.toBeNull();
    });
    await settled();
  }

  it("append one comment at once and send it with the browser's id, never user_id", async () => {
    const view = await open();
    expect(send(view, "  Looks good \n")).toBe("sent");
    await waitFor(() => {
      expect(bodies(view)).toEqual(["First", "Second", "Looks good"]);
    });
    await settled();
    expect(server.writes().map((w) => [w.table, w.op, w.values])).toEqual([
      [
        "comments",
        "insert",
        {
          id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
          task_id: T1,
          body: "Looks good",
        },
      ],
    ]);
    expect(serverBodies()).toEqual(["Second", "First", "Looks good"]);
    // No trigger records a comment, so the activity is not refetched.
    expect(reads().map((r) => r.table)).toEqual(["comments"]);
  });

  it("refuse a blank or too long body, another task id, or a task waiting to be deleted", async () => {
    const view = await open();
    pendingDeletes(client).set(T1, { phase: "sending" });
    const results = [send(view, " \n "), send(view, "a".repeat(4001)), send(view)];
    pendingDeletes(client).remove(T1);
    act(() => {
      results.push(view.result.current.writes.send("not-a-task", BODY));
    });
    expect(results).toEqual(["refused", "refused", "refused", "refused"]);
    await settled();
    expect(server.calls).toEqual([]);
  });

  it("refuse a body the database cannot store, keeping no draft", async () => {
    const view = await open();
    expect(send(view, "Null\u0000byte")).toBe("unsavable");
    expect(send(view, "Lone \uDC00 surrogate")).toBe("unsavable");
    await settled();
    expect(server.calls).toEqual([]);
    expect(view.result.current.draft).toBeNull();
  });

  it("refuse a send while the task's comments have not loaded", async () => {
    const view = renderHook(() => useCommentWrites(), { wrapper });
    let sent = "";
    act(() => {
      sent = view.result.current.send(T1, BODY);
    });
    expect(sent).toBe("refused");
    await settled();
    expect(server.calls).toEqual([]);
  });

  it("a failed send leaves the list, keeps its text as a draft, and says so without the text", async () => {
    const view = await open();
    await failOnce(view);
    expect(bodies(view)).toEqual(["First", "Second"]);
    expect(view.result.current.draft?.body).toBe(BODY);
    expect(toastsOf(view).map((t) => t.message)).toEqual([
      "Could not send the comment. Retry in a moment.",
    ]);
    expect(
      toastsOf(view)
        .map((t) => t.message)
        .join(" "),
    ).not.toMatch(/private|raw database/i);
  });

  it("a send whose id reads back as no row's offers no Retry in the toast", async () => {
    const view = await open();
    // A duplicate id that is not this guest's row: the read-back finds nothing, and a resend
    // would meet the same duplicate.
    once(isWrite("comments", "insert"), () => failure(409, "23505"));
    send(view);
    await waitFor(() => {
      expect(view.result.current.draft).not.toBeNull();
    });
    const [toast] = toastsOf(view);
    expect(toast?.message).toBe("Could not send the comment. Reload the page, then try again.");
    expect(toast?.action).toBeUndefined();
  });

  it("Retry from the toast sends the same comment once and clears the draft", async () => {
    const view = await open();
    await failOnce(view);
    const first = server.writes()[0]?.values;
    act(() => {
      toastsOf(view).at(-1)?.action?.onAction();
    });
    await settled();
    expect(view.result.current.draft).toBeNull();
    act(() => {
      view.result.current.draft?.retry();
    });
    await settled();
    expect(server.writes().map((w) => w.values)).toEqual([first, first]);
    expect(serverBodies().filter((b) => b === BODY)).toHaveLength(1);
    expect(bodies(view).at(-1)).toBe(BODY);
  });

  it("Retry from the drawer sends once, closes the toast, and the toast's Retry then does nothing", async () => {
    const view = await open();
    await failOnce(view);
    const toastRetry = toastsOf(view).at(-1)?.action?.onAction;
    act(() => {
      view.result.current.draft?.retry();
    });
    await settled();
    expect(toastsOf(view)).toEqual([]);
    expect(view.result.current.draft).toBeNull();
    act(() => {
      toastRetry?.();
    });
    await settled();
    expect(server.writes()).toHaveLength(2);
    expect(serverBodies().filter((b) => b === BODY)).toHaveLength(1);
  });

  it("Discard clears the draft and its toast and sends nothing", async () => {
    const view = await open();
    await failOnce(view);
    const toastRetry = toastsOf(view).at(-1)?.action?.onAction;
    act(() => {
      view.result.current.draft?.discard();
    });
    expect(view.result.current.draft).toBeNull();
    expect(toastsOf(view)).toEqual([]);
    act(() => {
      toastRetry?.();
    });
    await settled();
    expect(server.writes()).toHaveLength(1);
    expect(serverBodies()).not.toContain(BODY);
  });

  it("a later send of the same text that saves clears the draft, and the old Retry sends nothing", async () => {
    const view = await open();
    await failOnce(view);
    const toastRetry = toastsOf(view).at(-1)?.action?.onAction;
    send(view);
    await settled();
    expect(view.result.current.draft).toBeNull();
    expect(toastsOf(view)).toEqual([]);
    act(() => {
      toastRetry?.();
    });
    await settled();
    expect(server.writes()).toHaveLength(2);
    expect(serverBodies().filter((b) => b === BODY)).toHaveLength(1);
  });

  it("Discard, a successful Retry, or the same text saved leave no failed send holding the text", async () => {
    const failedBodies = () =>
      client
        .getMutationCache()
        .findAll({ status: "error" })
        .map((m) => (m.state.variables as { row?: { body?: string } } | undefined)?.row?.body);
    const view = await open();
    await failOnce(view);
    expect(failedBodies()).toEqual([BODY]);
    act(() => {
      view.result.current.draft?.discard();
    });
    expect(failedBodies()).toEqual([]);

    await failOnce(view);
    act(() => {
      view.result.current.draft?.retry();
    });
    await settled();
    expect(failedBodies()).toEqual([]);

    await failOnce(view);
    send(view);
    await settled();
    expect(view.result.current.draft).toBeNull();
    expect(failedBodies()).toEqual([]);
  });

  it("count every failed draft for the leave-page prompt, but none for a task that is gone", async () => {
    const view = await open();
    expect(view.result.current.unsent).toBe(0);
    server.state.intercept = (call) =>
      isWrite("comments", "insert")(call) ? failure(503) : undefined;
    send(view, "One");
    send(view, "Two");
    await settled();
    expect(view.result.current.unsent).toBe(2);
    server.state.intercept = () => undefined;
    act(() => {
      view.result.current.draft?.discard();
    });
    expect(view.result.current.unsent).toBe(1);
    act(() => {
      view.result.current.draft?.retry();
    });
    await settled();
    expect(view.result.current.unsent).toBe(0);
    server.db.tasks = server.db.tasks.filter((t) => t.id !== T1);
    send(view, "Three");
    await settled();
    expect(view.result.current.unsent).toBe(0);
  });

  it("closing the drawer keeps the draft, and its Retry still works when it opens again", async () => {
    const view = await open();
    await failOnce(view);
    view.unmount();
    const again = await open();
    expect(again.result.current.draft?.body).toBe(BODY);
    act(() => {
      again.result.current.draft?.retry();
    });
    await settled();
    expect(again.result.current.draft).toBeNull();
    expect(serverBodies().filter((b) => b === BODY)).toHaveLength(1);
  });

  it("show one draft at a time, oldest first, so no failed text is lost", async () => {
    const view = await open();
    server.state.intercept = (call) =>
      isWrite("comments", "insert")(call) ? failure(503) : undefined;
    send(view, "One");
    send(view, "Two");
    await settled();
    expect(view.result.current.draft?.body).toBe("One");
    act(() => {
      view.result.current.draft?.discard();
    });
    expect(view.result.current.draft?.body).toBe("Two");
  });

  it("a send that committed but timed out is not posted twice: the duplicate reads back as saved", async () => {
    const view = await open();
    let holdList = true;
    let committed = false;
    server.state.intercept = (call) => {
      if (isWrite("comments", "insert")(call) && !committed) {
        committed = true;
        server.commit(call);
        return never();
      }
      if (call.table === "comments" && call.op === "select" && call.filters.length === 1) {
        return holdList ? never() : undefined;
      }
      return undefined;
    };
    await timeOut(() => {
      view.result.current.writes.send(T1, BODY);
    });
    await waitFor(() => {
      expect(view.result.current.draft).not.toBeNull();
    });
    expect(toastsOf(view).map((t) => t.message)).toEqual([
      "Could not send the comment. Check your connection and retry.",
    ]);
    holdList = false;
    act(() => {
      view.result.current.draft?.retry();
    });
    await settled();
    expect(server.writes().map((w) => w.op)).toEqual(["insert", "insert"]);
    expect(serverBodies().filter((b) => b === BODY)).toHaveLength(1);
    expect(bodies(view).filter((b) => b === BODY)).toHaveLength(1);
    expect(view.result.current.draft).toBeNull();
    expect(toastsOf(view)).toEqual([]);
  });

  it("a send that committed but timed out and is listed again needs no request on Retry", async () => {
    const view = await open();
    once(isWrite("comments", "insert"), (call) => {
      server.commit(call);
      return never();
    });
    await timeOut(() => {
      view.result.current.writes.send(T1, BODY);
    });
    await waitFor(() => {
      expect(view.result.current.draft).not.toBeNull();
    });
    await settled();
    expect(bodies(view).at(-1)).toBe(BODY);
    server.calls.length = 0;
    act(() => {
      view.result.current.draft?.retry();
    });
    await settled();
    expect(server.writes()).toEqual([]);
    expect(view.result.current.draft).toBeNull();
    expect(serverBodies().filter((b) => b === BODY)).toHaveLength(1);
  });

  it("a send to a task deleted elsewhere says the task is gone, with no Retry and no draft", async () => {
    const view = await open();
    server.db.tasks = server.db.tasks.filter((t) => t.id !== T1);
    send(view);
    await settled();
    expect(toastsOf(view).map((t) => t.message)).toEqual(["This task no longer exists."]);
    expect(toastsOf(view).at(-1)?.action).toBeUndefined();
    expect(view.result.current.draft).toBeNull();
  });

  it("a Retry is refused, keeping the draft, while the task waits to be deleted or its comments are not loaded", async () => {
    const view = await open();
    await failOnce(view);
    server.calls.length = 0;
    pendingDeletes(client).set(T1, { phase: "sending" });
    act(() => {
      view.result.current.draft?.retry();
    });
    pendingDeletes(client).remove(T1);
    view.unmount();
    client.removeQueries({ queryKey: queryKeys.taskComments(T1) });
    const bare = renderHook(() => useFailedCommentDraft(T1), { wrapper });
    act(() => {
      bare.result.current?.retry();
    });
    await settled();
    expect(server.calls).toEqual([]);
    expect(bare.result.current?.body).toBe(BODY);
  });

  it("a send that fails while the task waits to be deleted keeps its draft without a toast", async () => {
    const view = await open();
    const held = deferred<Result>();
    once(isWrite("comments", "insert"), () => held.promise);
    send(view);
    pendingDeletes(client).set(T1, { phase: "sending" });
    held.resolve(failure(503));
    await settled();
    pendingDeletes(client).remove(T1);
    expect(toastsOf(view)).toEqual([]);
    expect(view.result.current.draft?.body).toBe(BODY);
  });

  it("wait behind earlier task writes and light the task's save indicator", async () => {
    const view = await open();
    const held = deferred<undefined>();
    const earlier = renderHook(
      () =>
        useMutation({
          mutationKey: [...taskMutationKey, "earlier"],
          mutationFn: () => held.promise,
        }),
      { wrapper },
    );
    act(() => {
      earlier.result.current.mutate();
    });
    send(view);
    await waitFor(() => {
      expect(view.result.current.saveT1).toBe("saving");
    });
    expect(server.writes()).toEqual([]);
    held.resolve(undefined);
    await settled();
    expect(server.writes()).toHaveLength(1);
  });
});

describe("subtask failures in the task's drawer", () => {
  it("a failed toggle is said in the drawer, and its Retry there saves it once", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "update"), () => failure(503));
    act(() => {
      writes(view).toggle(T1, C, true);
    });
    await waitFor(() => {
      expect(view.result.current.drawerT1?.message).toBe(
        "Could not save the change to the subtask. Retry in a moment.",
      );
    });
    await settled();
    expect(serverRow(C)?.is_done).toBe(false);
    act(() => {
      view.result.current.drawerT1?.onRetry?.();
      view.result.current.drawerT1?.onRetry?.();
    });
    await settled();
    expect(server.writes()).toHaveLength(2);
    expect(serverRow(C)?.is_done).toBe(true);
    expect(view.result.current.drawerT1).toBeNull();
    expect(view.result.current.toasts).toEqual([]);
  });

  it("a subtask gone on the server is said in the drawer with no Retry", async () => {
    const view = await mountBoard();
    server.db.subtasks = server.db.subtasks.filter((row) => row.id !== B);
    act(() => {
      writes(view).rename(T1, B, "Renamed");
    });
    await waitFor(() => {
      expect(view.result.current.drawerT1).toEqual({ message: "This subtask no longer exists." });
    });
  });

  it("a new write of the same subtask field closes the old failure", async () => {
    const view = await mountBoard();
    once(isWrite("subtasks", "update"), () => failure(503));
    act(() => {
      writes(view).toggle(T1, C, true);
    });
    await waitFor(() => {
      expect(view.result.current.drawerT1).not.toBeNull();
    });
    await settled();
    act(() => {
      writes(view).toggle(T1, C, true);
    });
    await settled();
    expect(view.result.current.drawerT1).toBeNull();
  });
});
