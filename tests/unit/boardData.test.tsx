import { QueryClientProvider, onlineManager, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissAllToasts, useToasts } from "../../src/components/toast/toastStore";
import { Toaster } from "../../src/components/toast/Toaster";
import { NO_NUMBER_YET, type Task, type TaskStatus } from "../../src/features/board/data/types";
import { createQueryClient } from "../../src/lib/queryClient";
import { queryKeys } from "../../src/lib/queryKeys";
import { onePage } from "./helpers/onePage";

type Result = { data: unknown; error: { code: string; message: string } | null; status: number };

const RAW = "raw database text that must never be shown";

const ok = (data: unknown, status = 200): Result => ({ data, error: null, status });
const failure = (status: number, code = ""): Result => ({
  data: null,
  error: { code, message: RAW },
  status,
});

const handlers = {
  select: vi.fn<() => Promise<Result>>(),
  lookup: vi.fn<(columns: string, id: unknown) => Promise<Result>>(),
  insert: vi.fn<(row: Record<string, unknown>) => Promise<Result>>(),
  update:
    vi.fn<(values: Record<string, unknown>, id: unknown, returning?: string) => Promise<Result>>(),
};

/** What PostgREST answers for an update, with or without `.select()`. */
function updated(id: unknown, returning?: string): Result {
  return returning ? ok([{ id }]) : ok(null, 204);
}

/** The signal each write was sent with, in order. */
const signals: AbortSignal[] = [];

/**
 * Sends a write with its signal, as postgrest-js does: an abort settles the request at once as a
 * response with status 0 and an empty code (see "postgrest-js reports an aborted write" below).
 */
function sendWith(send: () => Promise<Result>) {
  return {
    abortSignal: (signal: AbortSignal): Promise<Result> => {
      signals.push(signal);
      const aborted = new Promise<Result>((resolve) => {
        signal.addEventListener("abort", () => {
          resolve({ data: null, error: { code: "", message: RAW }, status: 0 });
        });
      });
      return Promise.race([send(), aborted]);
    },
  };
}

const fakeClient = {
  from: (table: string) => {
    if (table !== "tasks") throw new Error(`unexpected table ${table}`);
    return {
      select: (columns: string) => ({
        ...onePage(() => handlers.select()),
        eq: (_column: string, id: unknown) => sendWith(() => handlers.lookup(columns, id)),
      }),
      insert: (row: Record<string, unknown>) => ({
        select: () => ({
          abortSignal: (signal: AbortSignal) => ({
            single: () => sendWith(() => handlers.insert(row)).abortSignal(signal),
          }),
        }),
      }),
      update: (values: Record<string, unknown>) => ({
        eq: (_column: string, id: unknown) => ({
          select: (columns: string) => sendWith(() => handlers.update(values, id, columns)),
          ...sendWith(() => handlers.update(values, id)),
        }),
      }),
    };
  },
};

vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: fakeClient } }));

const { useTasks } = await import("../../src/features/board/data/useTasks");
const { useCreateTask } = await import("../../src/features/board/data/useCreateTask");
const { useMoveTask } = await import("../../src/features/board/data/useMoveTask");
const { WRITE_TIMEOUT_MS } = await import("../../src/lib/withDeadline");
const { useSaveError } = await import("../../src/features/board/data/saveFailures");
const { useUpdateTask, SAVED_SHOWN_MS } =
  await import("../../src/features/board/data/useUpdateTask");
const { useTaskSaveStatus } = await import("../../src/features/board/data/useTaskSaveStatus");

/** The board observes the task list, so invalidation refetches it. */
function useBoard() {
  useTasks();
  return useMoveTask();
}

const ID = {
  a: "00000000-0000-4000-8000-00000000000a",
  b: "00000000-0000-4000-8000-00000000000b",
  c: "00000000-0000-4000-8000-00000000000c",
};

function task(id: string, status: TaskStatus, position: number, number = 1): Task {
  return {
    id,
    user_id: "guest-1",
    number,
    title: `Task ${id.slice(-1)}`,
    description: null,
    status,
    priority: "normal",
    due_date: null,
    position,
    created_at: "2026-12-07T00:00:00Z",
    updated_at: "2026-12-07T00:00:00Z",
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      {children}
      <Toaster />
    </QueryClientProvider>
  );
}

function seed(tasks: Task[]) {
  client.setQueryData(queryKeys.tasks(), tasks);
}

function cached(): Task[] | undefined {
  return client.getQueryData<Task[]>(queryKeys.tasks());
}

const consoleCalls: (() => unknown[][])[] = [];

beforeEach(() => {
  client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } });
  signals.length = 0;
  handlers.select.mockReset().mockResolvedValue(ok([]));
  handlers.insert.mockReset();
  // A read by id answers with the row as the board last read it: what the server holds after a
  // failed write has been rolled back.
  handlers.lookup
    .mockReset()
    .mockImplementation((_columns, id) =>
      Promise.resolve(ok([cached()?.find((task) => task.id === id) ?? { id }])),
    );
  handlers.update
    .mockReset()
    .mockImplementation((_values, id, returning) => Promise.resolve(updated(id, returning)));
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  for (const method of ["log", "info", "warn", "error"] as const) {
    const spy = vi.spyOn(console, method);
    consoleCalls.push(() => spy.mock.calls);
  }
});

afterEach(() => {
  try {
    const printed = consoleCalls.flatMap((calls) => calls().flat().map(String)).join("\n");
    expect(printed).not.toContain(RAW);
    expect(document.body.innerHTML).not.toContain(RAW);
  } finally {
    consoleCalls.length = 0;
    act(() => {
      dismissAllToasts();
    });
    onlineManager.setOnline(true);
    client.clear();
    vi.restoreAllMocks();
  }
});

describe("useTasks", () => {
  it("loads the guest's tasks without filtering by user", async () => {
    const tasks = [task(ID.a, "todo", 1000)];
    handlers.select.mockResolvedValue(ok(tasks));

    const { result } = renderHook(() => useTasks(), { wrapper });

    expect(result.current.isPending).toBe(true);
    await waitFor(() => {
      expect(result.current.tasks).toEqual(tasks);
    });
    expect(result.current.error).toBeNull();
  });

  it("maps a failed load to human copy, and reload tries again", async () => {
    handlers.select.mockResolvedValueOnce(failure(0)).mockResolvedValueOnce(ok([]));

    const { result } = renderHook(() => useTasks(), { wrapper });

    await waitFor(() => {
      expect(result.current.error).toEqual({
        kind: "offline",
        message: "Could not load your board. Check your connection, then reload.",
      });
    });

    act(() => {
      result.current.reload();
    });
    await waitFor(() => {
      expect(result.current.error).toBeNull();
    });
    expect(handlers.select).toHaveBeenCalledTimes(2);
  });
});

describe("useCreateTask", () => {
  it("adds an untitled task at the bottom of its column straight away", async () => {
    seed([task(ID.a, "todo", 1000), task(ID.b, "todo", 3000), task(ID.c, "done", 9000)]);
    const saved = deferred<Result>();
    handlers.insert.mockReturnValue(saved.promise);

    const { result } = renderHook(() => useCreateTask(), { wrapper });
    let created!: Task;
    act(() => {
      created = result.current({ status: "todo" });
    });

    expect(created).toMatchObject({
      title: "Untitled task",
      status: "todo",
      position: 4000,
      number: NO_NUMBER_YET,
    });
    await waitFor(() => {
      expect(cached()?.find((t) => t.id === created.id)).toEqual(created);
    });
    await waitFor(() => {
      expect(handlers.insert).toHaveBeenCalledTimes(1);
    });
    expect(handlers.insert.mock.calls[0]?.[0]).toEqual({
      id: created.id,
      title: "Untitled task",
      status: "todo",
      position: 4000,
      number: NO_NUMBER_YET,
    });
    expect(handlers.insert.mock.calls[0]?.[0]).not.toHaveProperty("user_id");

    const invalidate = vi.spyOn(client, "invalidateQueries");
    saved.resolve(ok({ ...created, number: 7 }, 201));
    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.tasks() });
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.taskActivity(created.id) });
  });

  it("rolls back to the exact previous cache and Retry sends the same row", async () => {
    const before = [task(ID.a, "todo", 1000)];
    seed(before);
    const snapshot = structuredClone(before);
    handlers.insert.mockResolvedValueOnce(failure(500, "XX000"));

    const { result } = renderHook(() => useCreateTask(), { wrapper });
    let created!: Task;
    act(() => {
      created = result.current({ status: "todo" });
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not create the task. Retry in a moment.");
    expect(cached()).toEqual(snapshot);

    handlers.insert.mockResolvedValueOnce(ok({ ...created, number: 2 }, 201));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(handlers.insert).toHaveBeenCalledTimes(2);
    });
    expect(handlers.insert.mock.calls[1]?.[0]).toEqual(handlers.insert.mock.calls[0]?.[0]);
  });
});

describe("useCreateTask after a lost answer", () => {
  it("treats a duplicate id as saved: no error toast, and the list refetches", async () => {
    seed([]);
    handlers.insert.mockResolvedValueOnce(failure(409, "23505"));
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const { result } = renderHook(() => useCreateTask(), { wrapper });

    act(() => {
      result.current({ status: "todo" });
    });

    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.tasks() });
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(cached()).toHaveLength(1);
  });

  it("treats a duplicate id it cannot read back as missing, without Retry", async () => {
    seed([]);
    handlers.insert.mockResolvedValueOnce(failure(409, "23505"));
    handlers.lookup.mockResolvedValueOnce(ok([]));
    const { result } = renderHook(() => useCreateTask(), { wrapper });

    act(() => {
      result.current({ status: "todo" });
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not create the task. Reload the page, then try again.");
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(cached()).toEqual([]);
  });
});

describe("useMoveTask", () => {
  it("moves a card at once and writes one row", async () => {
    seed([task(ID.a, "todo", 1000), task(ID.b, "done", 1000)]);

    const { result } = renderHook(() => useMoveTask(), { wrapper });
    act(() => {
      result.current({ id: ID.a, status: "done", position: 2000 });
    });

    await waitFor(() => {
      expect(cached()?.find((t) => t.id === ID.a)).toMatchObject({
        status: "done",
        position: 2000,
      });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    expect(handlers.update).toHaveBeenCalledWith({ status: "done", position: 2000 }, ID.a, "id");
  });

  it("invalidates the tasks and the task's activity when it settles", async () => {
    seed([task(ID.a, "todo", 1000)]);
    const invalidate = vi.spyOn(client, "invalidateQueries");

    const { result } = renderHook(() => useMoveTask(), { wrapper });
    act(() => {
      result.current({ id: ID.a, status: "done", position: 1000 });
    });

    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.tasks() });
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.taskActivity(ID.a) });
  });

  it("rolls back to the exact previous cache and Retry repeats the same input", async () => {
    const before = [task(ID.a, "todo", 1000), task(ID.b, "done", 1000)];
    seed(before);
    const snapshot = structuredClone(before);
    handlers.update.mockResolvedValueOnce(failure(0));

    const { result } = renderHook(() => useMoveTask(), { wrapper });
    act(() => {
      result.current({ id: ID.a, status: "done", position: 2000 });
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not save the move. Check your connection and retry.");
    expect(cached()).toEqual(snapshot);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    expect(handlers.update.mock.calls[1]).toEqual(handlers.update.mock.calls[0]);
  });

  it("ends two quick moves of one card in the last position, without a flicker back", async () => {
    seed([task(ID.a, "todo", 1000)]);
    const first = deferred<Result>();
    const second = deferred<Result>();
    handlers.update.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    handlers.select.mockResolvedValue(ok([task(ID.a, "done", 3000)]));

    const { result } = renderHook(() => useBoard(), { wrapper });
    act(() => {
      result.current({ id: ID.a, status: "in_progress", position: 2000 });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    act(() => {
      result.current({ id: ID.a, status: "done", position: 3000 });
    });
    await waitFor(() => {
      expect(cached()?.[0]).toMatchObject({ status: "done", position: 3000 });
    });

    const seen: (Task | undefined)[] = [];
    const unsubscribe = client.getQueryCache().subscribe(() => {
      seen.push(cached()?.find((t) => t.id === ID.a));
    });
    first.resolve(updated(ID.a, "id"));
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    expect(handlers.select).not.toHaveBeenCalled();
    second.resolve(updated(ID.a, "id"));

    await waitFor(() => {
      expect(handlers.select).toHaveBeenCalledTimes(1);
    });
    unsubscribe();
    expect(cached()?.find((t) => t.id === ID.a)).toMatchObject({ status: "done", position: 3000 });
    expect(seen.every((t) => t?.status === "done" && t.position === 3000)).toBe(true);
  });

  it("still refetches when one of several moves fails", async () => {
    seed([task(ID.a, "todo", 1000), task(ID.b, "todo", 2000)]);
    const first = deferred<Result>();
    const second = deferred<Result>();
    handlers.update.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const { result } = renderHook(() => useBoard(), { wrapper });
    act(() => {
      result.current({ id: ID.a, status: "done", position: 1000 });
      result.current({ id: ID.b, status: "done", position: 2000 });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });

    first.resolve(failure(500));
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    second.resolve(updated(ID.b, "id"));

    await waitFor(() => {
      expect(handlers.select).toHaveBeenCalledTimes(1);
    });
  });

  it("re-spaces a crowded column with one update per card, the move first", async () => {
    seed([task(ID.a, "todo", 1000), task(ID.b, "done", 1000), task(ID.c, "done", 1000 + 4e-7)]);

    const { result } = renderHook(() => useMoveTask(), { wrapper });
    act(() => {
      result.current({ id: ID.a, status: "done", position: 1000 + 2e-7 });
    });

    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    expect(handlers.update.mock.calls).toEqual([
      [{ status: "done", position: 2000 }, ID.a, "id"],
      [{ position: 3000 }, ID.c],
    ]);
    expect(cached()?.map((t) => [t.id, t.status, t.position])).toEqual([
      [ID.a, "done", 2000],
      [ID.b, "done", 1000],
      [ID.c, "done", 3000],
    ]);
  });

  it("rolls back a re-space that fails midway, refetches at once, and Retry re-plans the full set", async () => {
    const before = [
      task(ID.a, "todo", 1000),
      task(ID.b, "done", 1000),
      task(ID.c, "done", 1000 + 4e-7),
    ];
    seed(before);
    handlers.select.mockResolvedValue(ok(structuredClone(before)));
    const slowTail = deferred<Result>();
    handlers.update.mockResolvedValueOnce(failure(500)).mockReturnValueOnce(slowTail.promise);

    const { result } = renderHook(() => useBoard(), { wrapper });
    act(() => {
      result.current({ id: ID.a, status: "done", position: 1000 + 2e-7 });
    });

    slowTail.resolve(ok(null, 204));
    await screen.findByRole("alert");
    await waitFor(() => {
      expect(handlers.select).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(4);
    });
    expect(handlers.update.mock.calls.slice(2)).toEqual(handlers.update.mock.calls.slice(0, 2));
  });

  it("restores the snapshot when a re-space fails", async () => {
    const before = [
      task(ID.a, "todo", 1000),
      task(ID.b, "done", 1000),
      task(ID.c, "done", 1000 + 4e-7),
    ];
    seed(before);
    const snapshot = structuredClone(before);
    handlers.update.mockResolvedValueOnce(updated(ID.a, "id")).mockResolvedValueOnce(failure(500));
    handlers.select.mockReturnValue(new Promise(() => undefined));

    const { result } = renderHook(() => useMoveTask(), { wrapper });
    act(() => {
      result.current({ id: ID.a, status: "done", position: 1000 + 2e-7 });
    });

    await screen.findByRole("alert");
    expect(cached()).toEqual(snapshot);
  });

  it("drops an earlier failure's Retry once the card is moved again", async () => {
    seed([task(ID.a, "todo", 1000)]);
    handlers.update.mockResolvedValueOnce(failure(503));
    const { result } = renderHook(() => ({ move: useBoard(), toasts: useToasts() }), { wrapper });

    act(() => {
      result.current.move({ id: ID.a, status: "done", position: 1000 });
    });
    await screen.findByRole("alert");
    const staleRetry = result.current.toasts[0]?.action?.onAction;
    expect(staleRetry).toBeTypeOf("function");

    act(() => {
      result.current.move({ id: ID.a, status: "in_review", position: 1000 });
    });
    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });

    act(() => {
      staleRetry?.();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handlers.update).toHaveBeenCalledTimes(2);
    expect(handlers.update.mock.calls.filter(([values]) => values.status === "done")).toHaveLength(
      1,
    );
  });

  it("never lets a failed move's Retry overwrite a later move of the same card", async () => {
    seed([task(ID.a, "todo", 1000)]);
    handlers.select.mockResolvedValue(ok([task(ID.a, "in_review", 1000)]));
    const held = deferred<Result>();
    handlers.update.mockReturnValueOnce(held.promise);
    const { result } = renderHook(() => ({ move: useBoard(), toasts: useToasts() }), { wrapper });

    act(() => {
      result.current.move({ id: ID.a, status: "done", position: 1000 });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    act(() => {
      result.current.move({ id: ID.a, status: "in_review", position: 1000 });
    });
    held.resolve(failure(503));
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    for (const toast of result.current.toasts) {
      act(() => {
        toast.action?.onAction();
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 20));

    const written = handlers.update.mock.calls
      .slice(1)
      .map(([values]) => values.status as string | undefined);
    expect(written).toEqual(["in_review"]);
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(cached()?.[0]).toMatchObject({ status: "in_review" });
  });

  it("builds a Retry's plan from the board after a neighbour has moved", async () => {
    seed([task(ID.a, "todo", 1000), task(ID.b, "done", 1000), task(ID.c, "done", 1000 + 4e-7)]);
    handlers.update.mockResolvedValueOnce(failure(503));
    handlers.select.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useMoveTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, status: "done", position: 1000 + 2e-7 });
    });
    await screen.findByRole("alert");
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });

    act(() => {
      result.current({ id: ID.c, status: "in_progress", position: 1000 });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(3);
    });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(4);
    });
    expect(handlers.update.mock.calls[3]).toEqual([
      { status: "done", position: 1000 + 2e-7 },
      ID.a,
      "id",
    ]);
  });

  it("re-plans a Retry from the board as it is now", async () => {
    seed([task(ID.a, "todo", 1000), task(ID.b, "done", 1000), task(ID.c, "done", 1000 + 4e-7)]);
    handlers.update.mockResolvedValueOnce(failure(503)).mockResolvedValueOnce(updated(ID.c));
    handlers.select.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useMoveTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, status: "done", position: 1000 + 2e-7 });
    });
    await screen.findByRole("alert");

    act(() => {
      client.setQueryData<Task[]>(queryKeys.tasks(), [
        task(ID.a, "todo", 1000),
        task(ID.b, "done", 1000),
        task(ID.c, "done", 8000),
      ]);
    });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(3);
    });
    expect(handlers.update.mock.calls[2]).toEqual([
      { status: "done", position: 1000 + 2e-7 },
      ID.a,
      "id",
    ]);
  });

  it("says a missing card no longer exists, rolls back and refetches, without Retry", async () => {
    const before = [task(ID.a, "todo", 1000)];
    seed(before);
    const snapshot = structuredClone(before);
    handlers.update.mockResolvedValueOnce(ok([]));
    handlers.select.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useBoard(), { wrapper });

    act(() => {
      result.current({ id: ID.a, status: "done", position: 1000 });
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This task no longer exists.");
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(cached()).toEqual(snapshot);
    expect(handlers.select).toHaveBeenCalledTimes(1);
  });

  it("sends task writes one after another, so the server ends with the last move", async () => {
    seed([task(ID.a, "todo", 1000)]);
    const server: string[] = [];
    const held = deferred<Result>();
    handlers.update
      .mockImplementationOnce(async (values, id, returning) => {
        const answer = await held.promise;
        server.push(String(values.status));
        return answer.error ? answer : updated(id, returning);
      })
      .mockImplementationOnce((values, id, returning) => {
        server.push(String(values.status));
        return Promise.resolve(updated(id, returning));
      });
    const { result } = renderHook(() => useMoveTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, status: "in_progress", position: 1000 });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    act(() => {
      result.current({ id: ID.a, status: "in_review", position: 1000 });
    });
    await waitFor(() => {
      expect(cached()?.[0]).toMatchObject({ status: "in_review" });
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handlers.update).toHaveBeenCalledTimes(1);

    held.resolve(ok(null));
    await waitFor(() => {
      expect(server).toEqual(["in_progress", "in_review"]);
    });
  });

  it("lets a queued later move go out after an earlier one fails, with no toast", async () => {
    seed([task(ID.a, "todo", 1000)]);
    const held = deferred<Result>();
    handlers.update.mockReturnValueOnce(held.promise);
    const { result } = renderHook(() => useBoard(), { wrapper });

    act(() => {
      result.current({ id: ID.a, status: "in_progress", position: 1000 });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    act(() => {
      result.current({ id: ID.a, status: "in_review", position: 1000 });
    });

    held.resolve(failure(500));
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    expect(handlers.update.mock.calls[1]?.[0]).toMatchObject({ status: "in_review" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("pauses while offline and sends the move on reconnect", async () => {
    seed([task(ID.a, "todo", 1000)]);
    const { result } = renderHook(() => useMoveTask(), { wrapper });

    onlineManager.setOnline(false);
    act(() => {
      result.current({ id: ID.a, status: "done", position: 1000 });
    });

    await waitFor(() => {
      expect(cached()?.[0]).toMatchObject({ status: "done" });
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handlers.update).not.toHaveBeenCalled();
    expect(client.getMutationCache().getAll()[0]?.state.isPaused).toBe(true);

    act(() => {
      onlineManager.setOnline(true);
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
  });
});

describe("useUpdateTask", () => {
  /** The board observes the task list, so invalidation refetches it. */
  function useEditing() {
    useTasks();
    return useUpdateTask();
  }

  it("saves at once and sends only the columns that changed", async () => {
    seed([task(ID.a, "todo", 1000)]);
    const { result } = renderHook(() => useUpdateTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, patch: { title: "  Plan the launch  ", priority: "normal" } });
    });

    await waitFor(() => {
      expect(cached()?.[0]?.title).toBe("Plan the launch");
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    expect(handlers.update).toHaveBeenCalledWith({ title: "Plan the launch" }, ID.a, "id");
  });

  it("sends nothing when nothing changed", async () => {
    seed([task(ID.a, "todo", 1000)]);
    const { result } = renderHook(() => useUpdateTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, patch: { title: "Task a ", description: null } });
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handlers.update).not.toHaveBeenCalled();
    expect(client.isMutating()).toBe(0);
  });

  it.each([
    ["an empty title", { title: "   " }],
    ["a title over 200 characters", { title: "x".repeat(201) }],
    ["an unknown priority", { priority: "critical" }],
    ["a date that does not exist", { due_date: "2026-02-30" }],
    ["a date with a time", { due_date: "2026-12-07T10:00:00Z" }],
    ["a column it may not set", { user_id: "someone-else" }],
    ["the number", { number: 9 }],
    ["the position", { position: 1 }],
  ])("refuses %s before any request, without throwing", (_case, patch) => {
    seed([task(ID.a, "todo", 1000)]);
    const { result } = renderHook(() => useUpdateTask(), { wrapper });

    expect(result.current({ id: ID.a, patch: patch as never })).toBe("refused");
    expect(handlers.update).not.toHaveBeenCalled();
  });

  it("saves a due date, a description, and clears them with null", async () => {
    seed([task(ID.a, "todo", 1000)]);
    const { result } = renderHook(() => useUpdateTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, patch: { due_date: "2026-12-24", description: "Notes" } });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    act(() => {
      result.current({ id: ID.a, patch: { due_date: null, description: null } });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });

    expect(handlers.update.mock.calls.map((call) => call[0])).toEqual([
      { due_date: "2026-12-24", description: "Notes" },
      { due_date: null, description: null },
    ]);
  });

  it("rolls back to the exact previous task, and Retry sends the same change again", async () => {
    const before = [task(ID.a, "todo", 1000), task(ID.b, "done", 1000)];
    seed(before);
    const snapshot = structuredClone(before);
    handlers.update.mockResolvedValueOnce(failure(500, "XX000"));
    const { result } = renderHook(() => useUpdateTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, patch: { priority: "urgent" } });
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not save the change. Retry in a moment.");
    expect(cached()).toEqual(snapshot);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(cached()?.[0]?.priority).toBe("urgent");
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    expect(handlers.update.mock.calls[1]?.[0]).toEqual({ priority: "urgent" });
  });

  it("keeps a later edit when an earlier one of another field fails", async () => {
    seed([task(ID.a, "todo", 1000)]);
    const held = deferred<Result>();
    handlers.update.mockReturnValueOnce(held.promise);
    const { result } = renderHook(() => useUpdateTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, patch: { title: "New title" } });
      result.current({ id: ID.a, patch: { description: "Kept" } });
    });
    held.resolve(failure(500));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not save the change.");
    expect(cached()?.[0]).toMatchObject({ title: "Task a", description: "Kept" });
  });

  it("stays quiet when the same field was edited again before the failure", async () => {
    seed([task(ID.a, "todo", 1000)]);
    const held = deferred<Result>();
    handlers.update.mockReturnValueOnce(held.promise);
    const { result } = renderHook(() => useUpdateTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, patch: { title: "First" } });
      result.current({ id: ID.a, patch: { title: "Second" } });
    });
    held.resolve(failure(500));

    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(cached()?.[0]?.title).toBe("Second");
  });

  it("drops an old Retry once the field has been edited since", async () => {
    seed([task(ID.a, "todo", 1000)]);
    handlers.update.mockResolvedValueOnce(failure(500));
    const { result } = renderHook(() => useUpdateTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, patch: { title: "Lost" } });
    });
    const alert = await screen.findByRole("alert");
    const retry = within(alert).getByRole("button", { name: "Retry" });
    act(() => {
      result.current({ id: ID.a, patch: { title: "Newer" } });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });

    fireEvent.click(retry);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handlers.update).toHaveBeenCalledTimes(2);
    expect(cached()?.[0]?.title).toBe("Newer");
  });

  it("says a missing task no longer exists, rolls back and refetches, without Retry", async () => {
    seed([task(ID.a, "todo", 1000)]);
    handlers.update.mockResolvedValueOnce(ok([]));
    const { result } = renderHook(() => useEditing(), { wrapper });
    await waitFor(() => {
      expect(handlers.select).toHaveBeenCalledTimes(0);
    });

    act(() => {
      result.current({ id: ID.a, patch: { title: "Gone" } });
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This task no longer exists.");
    expect(within(alert).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(handlers.select).toHaveBeenCalled();
    });
  });

  it("waits its turn behind other task writes", async () => {
    seed([task(ID.a, "todo", 1000)]);
    const held = deferred<Result>();
    handlers.update.mockReturnValueOnce(held.promise);
    const { result } = renderHook(() => ({ move: useMoveTask(), update: useUpdateTask() }), {
      wrapper,
    });

    act(() => {
      result.current.move({ id: ID.a, status: "done", position: 1000 });
      result.current.update({ id: ID.a, patch: { priority: "high" } });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handlers.update).toHaveBeenCalledTimes(1);

    held.resolve(updated(ID.a, "id"));
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    expect(handlers.update.mock.calls[1]?.[0]).toEqual({ priority: "high" });
  });
});

describe("a failed edit's Retry", () => {
  it("stays offered until every field it covers has been edited again", async () => {
    seed([task(ID.a, "todo", 1000)]);
    handlers.update.mockResolvedValueOnce(failure(500));
    const { result } = renderHook(() => useUpdateTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, patch: { title: "Lost", priority: "high" } });
    });
    await screen.findByRole("alert");

    act(() => {
      result.current({ id: ID.a, patch: { description: "Other field" } });
      result.current({ id: ID.a, patch: { title: "Again" } });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(3);
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not save the change.");

    act(() => {
      result.current({ id: ID.a, patch: { priority: "low" } });
    });
    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  it("is offered to the drawer too, and retrying there sends once and clears both", async () => {
    seed([task(ID.a, "todo", 1000)]);
    handlers.update.mockResolvedValueOnce(failure(500));
    const { result } = renderHook(
      () => ({ update: useUpdateTask(), error: useSaveError(ID.a), other: useSaveError(ID.b) }),
      { wrapper },
    );

    act(() => {
      result.current.update({ id: ID.a, patch: { priority: "urgent" } });
    });
    const toast = await screen.findByText("Could not save the change. Retry in a moment.");
    expect(result.current.error?.message).toBe("Could not save the change. Retry in a moment.");
    expect(result.current.other).toBeNull();
    // The drawer says it, so the toast is shown without being announced a second time.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    act(() => {
      result.current.error?.onRetry?.();
      result.current.error?.onRetry?.();
    });

    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    expect(result.current.error).toBeNull();
    await waitFor(() => {
      expect(toast).not.toBeInTheDocument();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handlers.update).toHaveBeenCalledTimes(2);
  });

  it("clears the drawer's error when the toast's own Retry is used", async () => {
    seed([task(ID.a, "todo", 1000)]);
    handlers.update.mockResolvedValueOnce(failure(500));
    const { result } = renderHook(() => ({ update: useUpdateTask(), error: useSaveError(ID.a) }), {
      wrapper,
    });
    act(() => {
      result.current.update({ id: ID.a, patch: { priority: "urgent" } });
    });

    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(result.current.error).toBeNull();
    });
    expect(handlers.update).toHaveBeenCalledTimes(2);
  });
});

describe("useTaskSaveStatus", () => {
  function useDrawer(id: string) {
    return { update: useUpdateTask(), status: useTaskSaveStatus(id) };
  }

  it("says saving while the task has an unfinished write, then saved briefly, then idle", async () => {
    seed([task(ID.a, "todo", 1000), task(ID.b, "todo", 2000)]);
    const held = deferred<Result>();
    handlers.update.mockReturnValueOnce(held.promise);
    const { result } = renderHook(() => useDrawer(ID.a), { wrapper });
    expect(result.current.status).toBe("idle");

    act(() => {
      result.current.update({ id: ID.a, patch: { title: "Saving" } });
    });
    await waitFor(() => {
      expect(result.current.status).toBe("saving");
    });

    held.resolve(updated(ID.a, "id"));
    await waitFor(() => {
      expect(result.current.status).toBe("saved");
    });
    await waitFor(
      () => {
        expect(result.current.status).toBe("idle");
      },
      { timeout: SAVED_SHOWN_MS + 1000 },
    );
  });

  it("is not saving for another task's write, and goes back to idle after a failure", async () => {
    seed([task(ID.a, "todo", 1000), task(ID.b, "todo", 2000)]);
    const held = deferred<Result>();
    handlers.update.mockReturnValueOnce(held.promise);
    const { result } = renderHook(() => ({ other: useTaskSaveStatus(ID.b), ...useDrawer(ID.a) }), {
      wrapper,
    });

    act(() => {
      result.current.update({ id: ID.a, patch: { title: "Fails" } });
    });
    await waitFor(() => {
      expect(result.current.status).toBe("saving");
    });
    expect(result.current.other).toBe("idle");

    held.resolve(failure(500));
    await screen.findByRole("alert");
    await waitFor(() => {
      expect(result.current.status).toBe("idle");
    });
  });
});

describe("a write that never answers", () => {
  const never = () => new Promise<Result>(() => undefined);

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function waitOutTheTimeout() {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS);
    });
  }

  /** A table that keeps what was written, for writes whose answer is lost. */
  function serverTable(rows: Task[]) {
    const stored = structuredClone(rows);
    handlers.select.mockImplementation(() => Promise.resolve(ok(structuredClone(stored))));
    return stored;
  }

  it("times out into rollback and the offline toast, then the next queued write is sent", async () => {
    const before = [task(ID.a, "todo", 1000), task(ID.b, "todo", 2000)];
    seed(before);
    const snapshot = structuredClone(before);
    handlers.update.mockImplementationOnce(never);
    const { result } = renderHook(() => useMoveTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, status: "done", position: 1000 });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    act(() => {
      result.current({ id: ID.b, status: "in_review", position: 1000 });
    });
    await act(async () => {
      // shouldAdvanceTime also lets real time through, so stop well short of the deadline.
      await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS - 1000);
    });
    expect(handlers.update).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not save the move. Check your connection and retry.");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(cached()?.find((t) => t.id === ID.a)).toEqual(snapshot[0]);
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    expect(handlers.update.mock.calls[1]?.slice(0, 2)).toEqual([
      { status: "in_review", position: 1000 },
      ID.b,
    ]);
  });

  it.each([
    ["answered", () => Promise.resolve(updated(ID.a, "id"))],
    ["refused", () => Promise.resolve(failure(500))],
  ])("clears its timer once the write is %s", async (_case, answer) => {
    seed([task(ID.a, "todo", 1000)]);
    handlers.update.mockImplementationOnce(answer);
    const { result } = renderHook(() => useMoveTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, status: "done", position: 1000 });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    await waitOutTheTimeout();
    await waitOutTheTimeout();

    expect(signals).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);
  });

  it("sends every write with its own deadline: create, read-back, move and re-space", async () => {
    seed([task(ID.a, "todo", 1000), task(ID.b, "done", 1000), task(ID.c, "done", 1000 + 4e-7)]);
    handlers.insert.mockResolvedValueOnce(failure(409, "23505"));
    const { result } = renderHook(() => ({ create: useCreateTask(), move: useMoveTask() }), {
      wrapper,
    });

    act(() => {
      result.current.create({ status: "todo" });
      result.current.move({ id: ID.a, status: "done", position: 1000 + 2e-7 });
    });

    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    expect(handlers.lookup).toHaveBeenCalledTimes(1);
    expect(signals).toHaveLength(4);
    expect(new Set(signals).size).toBe(4);
  });

  it("times out a field save into rollback and the connection toast", async () => {
    seed([task(ID.a, "todo", 1000)]);
    handlers.update.mockImplementationOnce(never);
    const { result } = renderHook(() => useUpdateTask(), { wrapper });

    act(() => {
      result.current({ id: ID.a, patch: { priority: "high" } });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    await waitOutTheTimeout();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not save the change. Check your connection and retry.");
    expect(cached()?.[0]?.priority).toBe("normal");
  });

  it("times out a create's read-back like any other write, with Retry", async () => {
    seed([]);
    handlers.insert.mockResolvedValueOnce(failure(409, "23505"));
    handlers.lookup.mockImplementationOnce(never);
    const { result } = renderHook(() => useCreateTask(), { wrapper });

    act(() => {
      result.current({ status: "todo" });
    });
    await waitFor(() => {
      expect(handlers.lookup).toHaveBeenCalledTimes(1);
    });
    await waitOutTheTimeout();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not create the task. Check your connection and retry.");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(cached()).toEqual([]);
  });

  it("ends a move that was saved but timed out in the right place after Retry", async () => {
    const stored = serverTable([task(ID.a, "todo", 1000), task(ID.b, "done", 1000)]);
    seed(structuredClone(stored));
    const write = (values: Record<string, unknown>, id: unknown) => {
      const row = stored.find((t) => t.id === id);
      if (row) Object.assign(row, values);
    };
    handlers.update
      .mockImplementationOnce((values, id) => {
        write(values, id);
        return never();
      })
      .mockImplementation((values, id, returning) => {
        write(values, id);
        return Promise.resolve(updated(id, returning));
      });
    const { result } = renderHook(() => useBoard(), { wrapper });

    act(() => {
      result.current({ id: ID.a, status: "done", position: 2000 });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    await waitOutTheTimeout();
    await screen.findByRole("alert");

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(2);
    });
    expect(handlers.update.mock.calls[1]?.[0]).toEqual({ status: "done", position: 2000 });
    // The cache holds the server's rows in column order.
    await waitFor(() => {
      expect(cached()).toEqual([...stored].sort((x, y) => x.position - y.position));
    });
    expect(stored.find((t) => t.id === ID.a)).toMatchObject({ status: "done", position: 2000 });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("ends a create that was saved but timed out as saved after Retry", async () => {
    const stored = serverTable([]);
    seed([]);
    handlers.insert.mockImplementationOnce((row) => {
      stored.push({ ...task(String(row.id), "todo", Number(row.position)), number: 1 });
      return never();
    });
    const { result } = renderHook(
      () => {
        useTasks();
        return useCreateTask();
      },
      { wrapper },
    );

    let created!: Task;
    act(() => {
      created = result.current({ status: "todo" });
    });
    await waitFor(() => {
      expect(handlers.insert).toHaveBeenCalledTimes(1);
    });
    await waitOutTheTimeout();
    await screen.findByRole("alert");

    handlers.insert.mockResolvedValueOnce(failure(409, "23505"));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(handlers.lookup).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(cached()).toEqual(stored);
    });
    expect(cached()?.[0]).toMatchObject({ id: created.id, number: 1 });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("never shows two cards when Retry follows a create the board already shows as saved", async () => {
    const stored = serverTable([]);
    seed([]);
    handlers.insert.mockImplementationOnce((row) => {
      stored.push({ ...task(String(row.id), "todo", Number(row.position)), number: 1 });
      return never();
    });
    const { result } = renderHook(
      () => {
        useTasks();
        return useCreateTask();
      },
      { wrapper },
    );

    let created!: Task;
    act(() => {
      created = result.current({ status: "todo" });
    });
    await waitFor(() => {
      expect(handlers.insert).toHaveBeenCalledTimes(1);
    });
    await waitOutTheTimeout();
    await screen.findByRole("alert");
    // The refetch after the timeout shows the row the server did save.
    await waitFor(() => {
      expect(cached()).toEqual(stored);
    });

    handlers.insert.mockImplementationOnce(never);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(handlers.insert).toHaveBeenCalledTimes(2);
    });
    expect(cached()?.filter((t) => t.id === created.id)).toHaveLength(1);
  });
});

describe("the mocked client", () => {
  it("is never asked for anything but the tasks table", () => {
    expect(() => fakeClient.from("team_members")).toThrow();
  });
});
