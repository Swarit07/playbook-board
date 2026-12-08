import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissAllToasts, UNDO_TOAST_DURATION_MS } from "../../src/components/toast/toastStore";
import { Toaster } from "../../src/components/toast/Toaster";
import type { Task, TaskStatus } from "../../src/features/board/data/types";
import { createQueryClient } from "../../src/lib/queryClient";
import { queryKeys } from "../../src/lib/queryKeys";
import { onePage } from "./helpers/onePage";

type Result = { data: unknown; error: { code: string; message: string } | null; status: number };

const RAW = "raw database text that must never be shown";
const ok = (data: unknown, status = 200): Result => ({ data, error: null, status });
const failure = (status: number): Result => ({
  data: null,
  error: { code: "", message: RAW },
  status,
});

const handlers = {
  select: vi.fn<() => Promise<Result>>(),
  update: vi.fn<(values: Record<string, unknown>, id: unknown) => Promise<Result>>(),
  remove: vi.fn<(id: unknown) => Promise<Result>>(),
};

/** Each write takes its signal, as postgrest-js builders do. */
const withSignal = (send: () => Promise<Result>) => ({
  abortSignal: () => send(),
});

const fakeClient = {
  from: () => ({
    select: () => onePage(() => handlers.select()),
    update: (values: Record<string, unknown>) => ({
      eq: (_column: string, id: unknown) => ({
        select: () => withSignal(() => handlers.update(values, id)),
      }),
    }),
    delete: () => ({
      eq: (_column: string, id: unknown) => ({
        select: () => withSignal(() => handlers.remove(id)),
      }),
    }),
  }),
};

vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: fakeClient } }));

const { useTasks } = await import("../../src/features/board/data/useTasks");
const { useMoveTask } = await import("../../src/features/board/data/useMoveTask");
const { useUpdateTask } = await import("../../src/features/board/data/useUpdateTask");
const { useDeleteTask } = await import("../../src/features/board/data/useDeleteTask");
const { usePendingDeletes } = await import("../../src/features/board/data/pendingDeletes");
const { failedDrafts } = await import("../../src/features/task/data/failedDrafts");

/** A comment that failed to send on `taskId`, kept as a draft. */
const draft = (commentId: string, taskId: string) => ({
  commentId,
  taskId,
  body: "Not sent",
  toastId: null,
  retry: () => undefined,
});
const draftTasks = () => [ID.a, ID.b].filter((id) => failedDrafts(client).first(id) !== null);

const ID = {
  a: "00000000-0000-4000-8000-00000000000a",
  b: "00000000-0000-4000-8000-00000000000b",
  c: "00000000-0000-4000-8000-00000000000c",
  d: "00000000-0000-4000-8000-00000000000d",
};

function task(id: string, status: TaskStatus, position: number): Task {
  return {
    id,
    user_id: "guest-1",
    number: 1,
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

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      {children}
      <Toaster />
    </QueryClientProvider>
  );
}

const cached = () => client.getQueryData<Task[]>(queryKeys.tasks());

/** The table on the server, which reads and deletes go to. */
let server: Task[] = [];

/** Puts the same tasks on the server and in the cache, as after a load. */
function serve(tasks: Task[]) {
  server = structuredClone(tasks);
  client.setQueryData(queryKeys.tasks(), tasks);
}

/** What the board sees, the delete function, and the hidden ids. */
function useBoard() {
  const { tasks } = useTasks();
  return { tasks, remove: useDeleteTask(), hidden: usePendingDeletes() };
}

const visibleIds = (tasks: Task[]) => tasks.map((t) => t.id);

async function toastExpires() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(UNDO_TOAST_DURATION_MS + 50);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } });
  server = [];
  handlers.select
    .mockReset()
    .mockImplementation(() => Promise.resolve(ok(structuredClone(server))));
  handlers.update.mockReset().mockImplementation((_v, id) => Promise.resolve(ok([{ id }])));
  handlers.remove.mockReset().mockImplementation((id) => {
    const found = server.some((t) => t.id === id);
    server = server.filter((t) => t.id !== id);
    return Promise.resolve(ok(found ? [{ id }] : []));
  });
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});

afterEach(() => {
  expect(document.body.innerHTML).not.toContain(RAW);
  act(() => {
    dismissAllToasts();
  });
  client.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useDeleteTask", () => {
  it("lets the task's failed comment drafts go once its delete succeeds, not while Undo can bring it back", async () => {
    serve([task(ID.a, "todo", 1000), task(ID.b, "todo", 2000)]);
    const { result } = renderHook(() => useBoard(), { wrapper });
    act(() => {
      failedDrafts(client).add(draft("c1", ID.a));
      failedDrafts(client).add(draft("c2", ID.b));
    });

    act(() => {
      result.current.remove(ID.a, vi.fn());
    });
    await screen.findByRole("button", { name: "Undo" });
    expect(draftTasks()).toEqual([ID.a, ID.b]);

    await toastExpires();
    await waitFor(() => {
      expect(handlers.remove).toHaveBeenCalledWith(ID.a);
    });
    await waitFor(() => {
      expect(draftTasks()).toEqual([ID.b]);
    });
    expect(failedDrafts(client).count()).toBe(1);
  });

  it("keeps the drafts when the delete fails, with the card back", async () => {
    serve([task(ID.a, "todo", 1000)]);
    handlers.remove.mockResolvedValueOnce(failure(500));
    const { result } = renderHook(() => useBoard(), { wrapper });
    act(() => {
      failedDrafts(client).add(draft("c1", ID.a));
    });

    act(() => {
      result.current.remove(ID.a, vi.fn());
    });
    await screen.findByRole("button", { name: "Undo" });
    await toastExpires();

    await screen.findByRole("button", { name: "Retry" });
    expect(visibleIds(result.current.tasks)).toEqual([ID.a]);
    expect(draftTasks()).toEqual([ID.a]);
  });

  it("keeps the drafts when the delete is undone", async () => {
    serve([task(ID.a, "todo", 1000)]);
    const { result } = renderHook(() => useBoard(), { wrapper });
    act(() => {
      failedDrafts(client).add(draft("c1", ID.a));
    });
    act(() => {
      result.current.remove(ID.a, vi.fn());
    });
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await toastExpires();
    expect(draftTasks()).toEqual([ID.a]);
  });

  it("hides the card at once and sends the delete only when its toast goes", async () => {
    serve([task(ID.a, "todo", 1000), task(ID.b, "todo", 2000)]);
    const { result } = renderHook(() => useBoard(), { wrapper });

    act(() => {
      result.current.remove(ID.a, vi.fn());
    });

    expect(visibleIds(result.current.tasks)).toEqual([ID.b]);
    const toast = await screen.findByRole("status", { name: "" });
    expect(toast).toHaveTextContent("Task deleted.");
    expect(within(toast).getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(handlers.remove).not.toHaveBeenCalled();

    await toastExpires();

    await waitFor(() => {
      expect(handlers.remove).toHaveBeenCalledWith(ID.a);
    });
    await waitFor(() => {
      expect(cached()?.map((t) => t.id)).toEqual([ID.b]);
    });
    expect(result.current.hidden.size).toBe(0);
  });

  it("sends at once when the toast is dismissed without Undo", async () => {
    serve([task(ID.a, "todo", 1000)]);
    const { result } = renderHook(() => useBoard(), { wrapper });
    act(() => {
      result.current.remove(ID.a, vi.fn());
    });

    fireEvent.click(await screen.findByRole("button", { name: "Dismiss notification" }));

    await waitFor(() => {
      expect(handlers.remove).toHaveBeenCalledWith(ID.a);
    });
  });

  it("Undo puts the card back exactly where it was and sends nothing", async () => {
    const before = [task(ID.a, "todo", 1000), task(ID.b, "todo", 2000), task(ID.c, "todo", 3000)];
    serve(before);
    const onUndo = vi.fn();
    const { result } = renderHook(() => useBoard(), { wrapper });

    act(() => {
      result.current.remove(ID.b, onUndo);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await toastExpires();

    expect(result.current.tasks).toEqual(before);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(handlers.remove).not.toHaveBeenCalled();
  });

  it("keeps the card hidden when the board refetches during the wait", async () => {
    serve([task(ID.a, "todo", 1000)]);
    server.push(task(ID.b, "todo", 2000));
    const { result } = renderHook(() => useBoard(), { wrapper });
    act(() => {
      result.current.remove(ID.a, vi.fn());
    });

    await act(async () => {
      await client.invalidateQueries({ queryKey: queryKeys.tasks() });
    });

    await waitFor(() => {
      expect(visibleIds(result.current.tasks)).toEqual([ID.b]);
    });
  });

  it("gives each delete its own Undo, and a fourth toast sends the first", async () => {
    serve([
      task(ID.a, "todo", 1000),
      task(ID.b, "todo", 2000),
      task(ID.c, "todo", 3000),
      task(ID.d, "todo", 4000),
    ]);
    const { result } = renderHook(() => useBoard(), { wrapper });

    for (const id of [ID.a, ID.b, ID.c]) {
      act(() => {
        result.current.remove(id, vi.fn());
      });
    }
    expect(await screen.findAllByRole("button", { name: "Undo" })).toHaveLength(3);
    expect(handlers.remove).not.toHaveBeenCalled();

    act(() => {
      result.current.remove(ID.d, vi.fn());
    });

    await waitFor(() => {
      expect(handlers.remove).toHaveBeenCalledWith(ID.a);
    });
    expect(handlers.remove).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(3);
  });

  it("sends every waiting delete when the board goes away", async () => {
    serve([task(ID.a, "todo", 1000), task(ID.b, "todo", 2000)]);
    const { result, unmount } = renderHook(() => useBoard(), { wrapper });
    act(() => {
      result.current.remove(ID.a, vi.fn());
      result.current.remove(ID.b, vi.fn());
    });

    unmount();

    await waitFor(() => {
      expect(handlers.remove).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("brings the card back with Retry when the delete fails", async () => {
    serve([task(ID.a, "todo", 1000)]);
    handlers.remove.mockResolvedValueOnce(failure(500));
    const { result } = renderHook(() => useBoard(), { wrapper });
    act(() => {
      result.current.remove(ID.a, vi.fn());
    });
    await toastExpires();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not delete the task. Retry in a moment.");
    expect(visibleIds(result.current.tasks)).toEqual([ID.a]);

    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));

    expect(visibleIds(result.current.tasks)).toEqual([]);
    await waitFor(() => {
      expect(handlers.remove).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(cached()).toEqual([]);
    });
  });

  it("counts a delete that matched no row as done", async () => {
    serve([task(ID.a, "todo", 1000)]);
    // Deleted elsewhere in the meantime.
    server = [];
    const { result } = renderHook(() => useBoard(), { wrapper });
    act(() => {
      result.current.remove(ID.a, vi.fn());
    });
    await toastExpires();

    await waitFor(() => {
      expect(cached()).toEqual([]);
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows no Retry for an earlier write that fails on a card waiting to be deleted", async () => {
    serve([task(ID.a, "todo", 1000)]);
    let answer!: (result: Result) => void;
    handlers.update.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { result } = renderHook(() => ({ ...useBoard(), move: useMoveTask() }), { wrapper });
    act(() => {
      result.current.move({ id: ID.a, status: "done", position: 1000 });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    act(() => {
      result.current.remove(ID.a, vi.fn());
    });

    await act(async () => {
      answer(failure(500));
      await Promise.resolve();
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(visibleIds(result.current.tasks)).toEqual([]);
  });

  it("says once, on Undo, that an edit made before the delete was not saved", async () => {
    serve([task(ID.a, "todo", 1000)]);
    let answer!: (result: Result) => void;
    handlers.update.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const { result } = renderHook(() => ({ ...useBoard(), update: useUpdateTask() }), {
      wrapper,
    });
    act(() => {
      result.current.update({ id: ID.a, patch: { title: "Never saved" } });
    });
    await waitFor(() => {
      expect(handlers.update).toHaveBeenCalledTimes(1);
    });
    act(() => {
      result.current.remove(ID.a, vi.fn());
    });
    await act(async () => {
      answer(failure(500));
      await Promise.resolve();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("An earlier change to this task was not saved.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });
});
