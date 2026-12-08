import { QueryClientProvider, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQueryClient } from "../../src/lib/queryClient";
import { queryKeys } from "../../src/lib/queryKeys";
import { WRITE_TIMEOUT_MS } from "../../src/lib/withDeadline";
import { createFakeServer, MAX_ROWS, type Call, type Result } from "./helpers/fakeServer";

const server = createFakeServer();
vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: server.client } }));

const { useTasks } = await import("../../src/features/board/data/useTasks");
const { useMembers, useTaskAssignees } = await import("../../src/features/team/data/useMembers");
const { useLabels, useTaskLabels } = await import("../../src/features/labels/data/useLabels");
const { MAX_PAGES } = await import("../../src/features/board/data/readAll");

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** A creation time `n` seconds into the year. */
const at = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString();

type Loose = Record<string, unknown>;

interface List {
  name: string;
  table: "tasks" | "team_members" | "labels" | "task_assignees" | "task_labels";
  key: QueryKey;
  /** The hook the board reads the list with; returns its load error. */
  use: () => { error: { message: string } | null };
  /** The `i`th row. Ids rise with `i` while the order the board shows falls, where it has one. */
  row: (i: number) => Loose;
  /** The rows as the board shows them, from the cache, for comparison. */
  shown: (rows: Loose[]) => unknown[];
  tooMany: string;
}

const byPosition = (rows: Loose[]) =>
  [...rows].sort((a, b) => Number(a.position) - Number(b.position)).map((row) => row.id);
const byCreation = (rows: Loose[]) =>
  [...rows]
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .map((r) => r.id);
const joins = (ref: string) => (rows: Loose[]) =>
  rows.map((row) => `${String(row.task_id ?? row.taskId)}:${String(row[ref] ?? row.refId)}`).sort();

const LISTS: List[] = [
  {
    name: "tasks",
    table: "tasks",
    key: queryKeys.tasks(),
    use: () => useTasks(),
    row: (i) => ({
      id: uuid(i),
      title: "Task",
      status: "todo",
      priority: "normal",
      position: (5000 - i) * 10,
      created_at: at(i),
    }),
    shown: byPosition,
    tooMany: "This board has more tasks than can be loaded.",
  },
  {
    name: "members",
    table: "team_members",
    key: queryKeys.members(),
    use: () => useMembers(),
    row: (i) => ({ id: uuid(i), name: "Member", color: "blue", created_at: at(5000 - i) }),
    shown: byCreation,
    tooMany: "This board has more members than can be loaded.",
  },
  {
    name: "labels",
    table: "labels",
    key: queryKeys.labels(),
    use: () => useLabels(),
    row: (i) => ({
      id: uuid(i),
      name: `Label ${String(i)}`,
      color: "red",
      created_at: at(5000 - i),
    }),
    shown: byCreation,
    tooMany: "This board has more labels than can be loaded.",
  },
  {
    name: "assignees",
    table: "task_assignees",
    key: queryKeys.taskAssignees(),
    use: () => useTaskAssignees(),
    // Three members per task, so a page can end inside one task's rows.
    row: (i) => ({ task_id: uuid(Math.floor(i / 3)), member_id: uuid(900_000 + (i % 3)) }),
    shown: joins("member_id"),
    tooMany: "This board has more assignments than can be loaded.",
  },
  {
    name: "task labels",
    table: "task_labels",
    key: queryKeys.taskLabels(),
    use: () => useTaskLabels(),
    row: (i) => ({ task_id: uuid(Math.floor(i / 3)), label_id: uuid(800_000 + (i % 3)) }),
    shown: joins("label_id"),
    tooMany: "This board has more assignments than can be loaded.",
  },
];

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function seed(list: List, count: number): Loose[] {
  const rows = Array.from({ length: count }, (_, i) => list.row(i));
  (server.db[list.table] as unknown as Loose[]).push(...rows);
  return rows;
}

const reads = (list: List) =>
  server.calls.filter((call) => call.table === list.table && call.op === "select");

function always(match: (call: Call) => boolean, answer: (call: Call) => Result | Promise<Result>) {
  server.state.intercept = (call) => (match(call) ? answer(call) : undefined);
}

beforeEach(() => {
  server.reset();
  client = createQueryClient();
});

afterEach(() => {
  vi.useRealTimers();
  client.clear();
});

describe.each(LISTS)("the board's $name read", (list) => {
  it("loads all 1001 rows past the 1000-row cap, in the order the board shows", async () => {
    const rows = seed(list, MAX_ROWS + 1);

    renderHook(() => list.use(), { wrapper });

    await waitFor(() => {
      expect(client.getQueryData<Loose[]>(list.key)).toHaveLength(MAX_ROWS + 1);
    });
    expect(list.shown(client.getQueryData<Loose[]>(list.key) ?? [])).toEqual(list.shown(rows));
    if (list.shown === byPosition || list.shown === byCreation) {
      expect((client.getQueryData<Loose[]>(list.key) ?? []).map((row) => row.id)).toEqual(
        list.shown(rows),
      );
    }
    expect(reads(list)).toHaveLength(2);
  });

  it("never skips a row when one already read is deleted between pages", async () => {
    server.state.maxRows = 3;
    const rows = seed(list, 8);
    const table = server.db[list.table] as unknown as Loose[];
    let pages = 0;
    server.state.intercept = (call) => {
      if (call.table === list.table && call.op === "select" && ++pages === 2) {
        table.splice(table.indexOf(rows[0] as Loose), 1);
      }
      return undefined;
    };

    renderHook(() => list.use(), { wrapper });

    await waitFor(() => {
      expect(client.getQueryData<Loose[]>(list.key)).toHaveLength(8);
    });
    expect(list.shown(client.getQueryData<Loose[]>(list.key) ?? [])).toEqual(list.shown(rows));
  });

  it("fails with its fixed copy past the page ceiling, showing no partial list", async () => {
    server.state.maxRows = 1;
    seed(list, MAX_PAGES + 5);

    const view = renderHook(() => list.use(), { wrapper });

    await waitFor(
      () => {
        expect(view.result.current.error?.message).toBe(list.tooMany);
      },
      { timeout: 4000 },
    );
    expect(client.getQueryData(list.key)).toBeUndefined();
    // One attempt and its one retry, each stopping at the ceiling.
    expect(reads(list)).toHaveLength(MAX_PAGES * 2);
  });

  it("fails a page that never answers at the deadline, with the connection copy", async () => {
    always(
      (call) => call.table === list.table && call.op === "select",
      () => new Promise<Result>(() => undefined),
    );
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const view = renderHook(() => list.use(), { wrapper });
    // The read, then its one retry a second later, each abandoned at the deadline.
    for (const step of [WRITE_TIMEOUT_MS, 1000, WRITE_TIMEOUT_MS, 1000]) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(step);
      });
    }
    vi.useRealTimers();

    await waitFor(() => {
      expect(view.result.current.error?.message).toBe(
        "Could not load your board. Check your connection, then reload.",
      );
    });
    expect(reads(list)).toHaveLength(2);
    expect(reads(list).every((call) => call.signal?.aborted)).toBe(true);
  });

  it("aborts its request when the fetch is cancelled", async () => {
    always(
      (call) => call.table === list.table && call.op === "select",
      () => new Promise<Result>(() => undefined),
    );
    renderHook(() => list.use(), { wrapper });
    await waitFor(() => {
      expect(reads(list)).toHaveLength(1);
    });
    expect(reads(list)[0]?.signal?.aborted).toBe(false);

    await act(async () => {
      await client.cancelQueries({ queryKey: list.key });
    });

    expect(reads(list)[0]?.signal?.aborted).toBe(true);
  });
});
