import { QueryClientProvider, useIsMutating, type QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissAllToasts, useToasts } from "../../src/components/toast/toastStore";
import { createQueryClient } from "../../src/lib/queryClient";
import { queryKeys } from "../../src/lib/queryKeys";
import {
  createFakeServer,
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
const { MAX_PAGES, PAGE_SIZE } = await import("../../src/features/task/data/readAll");
const { taskMutationKey } = await import("../../src/features/board/data/mutationSupport");
const { useTaskSaveStatus } = await import("../../src/features/board/data/useTaskSaveStatus");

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
function always(match: (call: Call) => boolean, answer: (call: Call) => Result) {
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
