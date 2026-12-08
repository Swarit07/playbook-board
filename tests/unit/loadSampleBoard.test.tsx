import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissAllToasts } from "../../src/components/toast/toastStore";
import { Toaster } from "../../src/components/toast/Toaster";
import type { Task } from "../../src/features/board/data/types";
import { createQueryClient } from "../../src/lib/queryClient";
import { queryKeys } from "../../src/lib/queryKeys";
import { onePage } from "./helpers/onePage";

type Result = { data: unknown; error: { code: string; message: string } | null; status: number };

const RAW = "raw database text that must never be shown";
const GUEST = "00000000-0000-4000-8000-0000000000a1";
const ok = (data: unknown, status = 200): Result => ({ data, error: null, status });
const failure = (status: number, code = ""): Result => ({
  data: null,
  error: { code, message: RAW },
  status,
});

const handlers = {
  select: vi.fn<() => Promise<Result>>(),
  insert: vi.fn<(rows: Record<string, unknown>[]) => Promise<Result>>(),
  readBack: vi.fn<(ids: unknown) => Promise<Result>>(),
  others: vi.fn<(except: string) => Promise<Result>>(),
};
const signals: AbortSignal[] = [];

/** Sends with the signal, and like postgrest-js answers an abort as status 0. */
function sendWith(send: () => Promise<Result>) {
  return {
    abortSignal: (signal: AbortSignal) => {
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
  from: () => ({
    select: () => ({
      ...onePage(() => handlers.select()),
      in: (_column: string, ids: unknown) => sendWith(() => handlers.readBack(ids)),
      not: (_column: string, _operator: string, except: string) => ({
        limit: () => sendWith(() => handlers.others(except)),
      }),
    }),
    insert: (rows: Record<string, unknown>[]) => ({
      select: () => sendWith(() => handlers.insert(rows)),
    }),
  }),
};

vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: fakeClient } }));

const { useLoadSampleBoard } = await import("../../src/features/board/data/useLoadSampleBoard");
const { useTasks } = await import("../../src/features/board/data/useTasks");
const { hasOtherTasks } = await import("../../src/features/board/data/api");
const { WRITE_TIMEOUT_MS } = await import("../../src/lib/withDeadline");
const { readDemoTaskIds } = await import("../../src/features/board/demoTasks");
const { SAMPLE_TASKS } = await import("../../src/features/board/sampleBoard");
const { pendingDeletes } = await import("../../src/features/board/data/pendingDeletes");

let client: QueryClient;
/** The table on the server. */
let server: Task[] = [];

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      {children}
      <Toaster />
    </QueryClientProvider>
  );
}

const cached = () => client.getQueryData<Task[]>(queryKeys.tasks());

/** Stores the rows as the database would: the guest's id and a number from the trigger. */
function store(rows: Record<string, unknown>[]) {
  for (const row of rows) {
    server.push({ ...(row as Task), user_id: GUEST, number: server.length + 1 });
  }
  return rows.map((row) => ({ id: row.id, user_id: GUEST }));
}

function useBoard() {
  useTasks();
  return useLoadSampleBoard();
}

beforeEach(() => {
  client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } });
  client.setQueryData(queryKeys.tasks(), []);
  server = [];
  signals.length = 0;
  localStorage.clear();
  handlers.select
    .mockReset()
    .mockImplementation(() => Promise.resolve(ok(structuredClone(server))));
  handlers.insert.mockReset().mockImplementation((rows) => Promise.resolve(ok(store(rows), 201)));
  handlers.readBack.mockReset().mockImplementation((ids) => {
    const wanted = new Set(ids as string[]);
    return Promise.resolve(
      ok(server.filter((t) => wanted.has(t.id)).map((t) => ({ id: t.id, user_id: t.user_id }))),
    );
  });
  handlers.others.mockReset().mockImplementation((except) => {
    const mine = new Set(except.replace(/^\(|\)$/g, "").split(","));
    return Promise.resolve(
      ok(
        server
          .filter((t) => !mine.has(t.id))
          .slice(0, 1)
          .map((t) => ({ id: t.id })),
      ),
    );
  });
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});

/** A task of the guest's own, as the server stores it. */
function ownTask(title: string): Task {
  return {
    id: crypto.randomUUID(),
    user_id: GUEST,
    number: server.length + 1,
    title,
    description: null,
    status: "todo",
    priority: "normal",
    due_date: null,
    position: 1000,
    created_at: "2026-12-07T10:00:00.000Z",
    updated_at: "2026-12-07T10:00:00.000Z",
  };
}

afterEach(() => {
  expect(document.body.innerHTML).not.toContain(RAW);
  act(() => {
    dismissAllToasts();
  });
  client.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useLoadSampleBoard", () => {
  it("shows every sample task at once and saves them in one request", async () => {
    const { result } = renderHook(() => useBoard(), { wrapper });

    act(() => {
      result.current.load();
    });

    await waitFor(() => {
      expect(cached()).toHaveLength(SAMPLE_TASKS.length);
    });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    expect(handlers.insert).toHaveBeenCalledTimes(1);
    const sent = handlers.insert.mock.calls[0]?.[0] ?? [];
    expect(sent).toHaveLength(SAMPLE_TASKS.length);
    for (const row of sent) {
      expect(row).not.toHaveProperty("user_id");
      expect(Object.keys(row).sort()).toEqual(
        [
          "description",
          "due_date",
          "id",
          "number",
          "position",
          "priority",
          "status",
          "title",
        ].sort(),
      );
    }
    expect(signals).toHaveLength(2);
    expect([...readDemoTaskIds(GUEST)].sort()).toEqual(sent.map((row) => String(row.id)).sort());
  });

  it("loads once when asked twice, and not again once the board has tasks", async () => {
    const { result } = renderHook(() => useBoard(), { wrapper });

    act(() => {
      result.current.load();
      result.current.load();
    });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    act(() => {
      result.current.load();
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handlers.insert).toHaveBeenCalledTimes(1);
  });

  it("rolls back to the exact previous board and Retry sends the same rows", async () => {
    handlers.insert.mockResolvedValueOnce(failure(500));
    const { result } = renderHook(() => useBoard(), { wrapper });

    act(() => {
      result.current.load();
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load the sample board. Retry in a moment.");
    expect(cached()).toEqual([]);
    expect(readDemoTaskIds(GUEST)).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(handlers.insert).toHaveBeenCalledTimes(2);
    });
    expect(handlers.insert.mock.calls[1]?.[0]).toEqual(handlers.insert.mock.calls[0]?.[0]);
    await waitFor(() => {
      expect(cached()).toHaveLength(SAMPLE_TASKS.length);
    });
  });

  it("ends as saved after Retry when a timed-out insert had been saved", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    handlers.insert.mockImplementationOnce((rows) => {
      store(rows);
      return new Promise(() => undefined);
    });
    const { result } = renderHook(() => useBoard(), { wrapper });

    act(() => {
      result.current.load();
    });
    await waitFor(() => {
      expect(handlers.insert).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS);
    });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load the sample board. Check your connection");

    handlers.insert.mockResolvedValueOnce(failure(409, "23505"));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(handlers.readBack).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(cached()).toHaveLength(SAMPLE_TASKS.length);
    });
    expect(new Set(cached()?.map((t) => t.id)).size).toBe(SAMPLE_TASKS.length);
    expect(readDemoTaskIds(GUEST)).toHaveLength(SAMPLE_TASKS.length);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("loads when the board's only task is waiting to be deleted", async () => {
    const leaving = ownTask("Leaving soon");
    // Until its Undo toast goes, the delete is not sent: the row is still on the server.
    server.push(leaving);
    client.setQueryData(queryKeys.tasks(), [leaving]);
    pendingDeletes(client).set(leaving.id, { phase: "waiting", toastId: -1 });
    const { result } = renderHook(() => useLoadSampleBoard(), { wrapper });

    act(() => {
      result.current.load();
    });

    await waitFor(() => {
      expect(handlers.insert).toHaveBeenCalledTimes(1);
    });
    expect(handlers.others.mock.calls[0]?.[0]).toContain(leaving.id);
  });

  it("sends no insert when the guest already has tasks this tab has not seen, and refetches", async () => {
    const elsewhere = ownTask("Added in another tab");
    server.push(elsewhere);
    const { result } = renderHook(() => useBoard(), { wrapper });

    act(() => {
      result.current.load();
    });

    await waitFor(() => {
      expect(cached()?.map((t) => t.id)).toEqual([elsewhere.id]);
    });
    expect(handlers.others).toHaveBeenCalledTimes(1);
    expect(handlers.insert).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      await screen.findByText("The board already has tasks, so the sample board was not added."),
    ).toBeInTheDocument();
    expect(readDemoTaskIds(GUEST)).toEqual([]);
  });

  it("builds the server check's filter from UUIDs only", async () => {
    await expect(hasOtherTasks(["x) or (id.is.null"])).rejects.toThrow();
    await expect(hasOtherTasks([])).rejects.toThrow();
    expect(handlers.others).not.toHaveBeenCalled();
  });

  it("takes the sample back off at once when the guest already has tasks", async () => {
    server.push(ownTask("Added in another tab"));
    let answerRefetch: () => void = () => undefined;
    // The refetch after the check waits, as it does behind another task write.
    handlers.select.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerRefetch = () => {
            resolve(ok(structuredClone(server)));
          };
        }),
    );
    const { result } = renderHook(() => useBoard(), { wrapper });

    act(() => {
      result.current.load();
    });

    await waitFor(() => {
      expect(handlers.others).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(cached()).toEqual([]);
    });
    expect(handlers.insert).not.toHaveBeenCalled();
    answerRefetch();
    await waitFor(() => {
      expect(cached()).toHaveLength(1);
    });
  });

  it("Retry does not load once the board has a task of the guest's own", async () => {
    handlers.insert.mockResolvedValueOnce(failure(500));
    const { result } = renderHook(() => useBoard(), { wrapper });
    act(() => {
      result.current.load();
    });
    await screen.findByRole("alert");

    act(() => {
      client.setQueryData(queryKeys.tasks(), [ownTask("My own task")]);
    });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(handlers.insert).toHaveBeenCalledTimes(1);
    expect(handlers.others).toHaveBeenCalledTimes(1);
  });

  it("reports the rows missing when a duplicate id reads back only some of them", async () => {
    handlers.insert.mockResolvedValueOnce(failure(409, "23505"));
    handlers.readBack.mockImplementationOnce((ids) =>
      Promise.resolve(ok([{ id: (ids as string[])[0], user_id: GUEST }])),
    );
    const { result } = renderHook(() => useBoard(), { wrapper });

    act(() => {
      result.current.load();
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load the sample board.");
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(cached()).toEqual([]);
    expect(readDemoTaskIds(GUEST)).toEqual([]);
  });
});
