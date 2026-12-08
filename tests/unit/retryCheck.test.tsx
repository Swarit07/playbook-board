import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  dismissAllToasts,
  dismissToast,
  useToasts,
  type Toast,
} from "../../src/components/toast/toastStore";
import { createQueryClient } from "../../src/lib/queryClient";
import { queryKeys } from "../../src/lib/queryKeys";
import { createFakeServer, failure, type Call } from "./helpers/fakeServer";

const server = createFakeServer();
vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: server.client } }));

const { useTasks } = await import("../../src/features/board/data/useTasks");
const { useUpdateTask } = await import("../../src/features/board/data/useUpdateTask");
const { useSaveError } = await import("../../src/features/board/data/saveFailures");
const { CHANGED_ELSEWHERE } = await import("../../src/features/board/data/retryCheck");
const { forgetInMemory } = await import("../../src/features/auth/endSession");
const { useSubtasks } = await import("../../src/features/task/data/useSubtasks");
const { useSubtaskWrites } = await import("../../src/features/task/data/useSubtaskWrites");
const { useMembers, useMemberWrites } = await import("../../src/features/team/data/useMembers");
const { useLabels, useLabelWrites } = await import("../../src/features/labels/data/useLabels");

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TASK = uuid(1);
const A = uuid(101);
const B = uuid(102);
const C = uuid(103);
const MEMBER = uuid(201);
const LABEL = uuid(301);

const CONNECTION = "Could not save the change. Retry in a moment.";

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function useEverything() {
  return {
    tasks: useTasks(),
    update: useUpdateTask(),
    subtasks: useSubtasks(),
    subtaskWrites: useSubtaskWrites(),
    members: useMembers(),
    memberWrites: useMemberWrites(),
    labels: useLabels(),
    labelWrites: useLabelWrites(),
    toasts: useToasts(),
    saveError: useSaveError(TASK),
  };
}

type View = Awaited<ReturnType<typeof render>>;

async function render() {
  server.db.tasks.push({
    id: TASK,
    title: "Plan",
    status: "todo",
    priority: "normal",
    due_date: null,
    description: null,
    position: 1000,
  } as never);
  const subtask = (id: string, title: string, position: number) => ({
    id,
    task_id: TASK,
    title,
    is_done: false,
    position,
    created_at: "2026-12-01T00:00:00Z",
  });
  server.db.subtasks.push(
    subtask(A, "Outline", 1000),
    subtask(B, "Sources", 2000),
    subtask(C, "Copy", 3000),
  );
  server.db.team_members.push({ id: MEMBER, name: "Ada", color: "blue" });
  server.db.labels.push({ id: LABEL, name: "Bug", color: "orange" });
  const view = renderHook(useEverything, { wrapper });
  await waitFor(() => {
    expect(view.result.current.tasks.isPending).toBe(false);
    expect(view.result.current.subtasks.isPending).toBe(false);
    expect(view.result.current.members.members).toHaveLength(1);
    expect(view.result.current.labels.labels).toHaveLength(1);
  });
  return view;
}

/** Fails the first request `match` picks with a 503; the database answers the rest. */
function failOnce(match: (call: Call) => boolean) {
  let used = false;
  server.state.intercept = (call) => {
    if (used || !match(call)) return undefined;
    used = true;
    return failure(503);
  };
}

const writeTo = (table: string) => (call: Call) => call.table === table && call.op === "update";

const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

const errorToast = (toasts: readonly Toast[]) => toasts.find((toast) => toast.tone === "error");

/**
 * Makes `write` fail once, waits for its Retry, runs `elsewhere` (another tab, or the failed save
 * having landed after all), then presses Retry and returns the requests it sent.
 */
async function failThenRetry(
  view: View,
  table: string,
  write: () => void,
  elsewhere: () => void,
  press: "toast" | "drawer" = "toast",
): Promise<Call[]> {
  failOnce(writeTo(table));
  act(write);
  await waitFor(() => {
    expect(errorToast(view.result.current.toasts)?.action?.label).toBe("Retry");
  });
  await settled();
  server.state.intercept = () => undefined;
  elsewhere();
  server.calls.length = 0;
  const toast = errorToast(view.result.current.toasts);
  const retry =
    press === "toast" ? toast?.action?.onAction : view.result.current.saveError?.onRetry;
  expect(retry).toBeDefined();
  // As the toast's button does: its action, then the toast goes.
  act(() => {
    retry?.();
    if (press === "toast" && toast) dismissToast(toast.id);
  });
  await settled();
  return [...server.calls];
}

const updates = (calls: Call[], table: string) => calls.filter(writeTo(table));

/** The one read a Retry sends first: by id, naming columns only, with no field text in it. */
function expectReadById(calls: Call[], table: string, columns: string, id: string) {
  const [first] = calls;
  expect(first?.table).toBe(table);
  expect(first?.op).toBe("select");
  expect(first?.columns).toBe(columns);
  expect(first?.filters.find((filter) => filter.column === "id")?.value).toBe(id);
  const sent = JSON.stringify(first?.filters);
  for (const text of ["Renamed", "Plan", "Outline", "Ada", "Bug"]) {
    expect(sent).not.toContain(text);
  }
}

function expectChangedNotice(view: View) {
  const toast = errorToast(view.result.current.toasts);
  expect(toast?.message).toBe(CHANGED_ELSEWHERE);
  expect(toast?.action).toBeUndefined();
}

const shownTask = () =>
  client.getQueryData<{ id: string; title: string; priority: string }[]>(queryKeys.tasks())?.[0];

const shownSubtask = (id: string) =>
  client
    .getQueryData<{ id: string; title: string; position: number }[]>(queryKeys.subtasks())
    ?.find((row) => row.id === id);

const taskRow = () => server.db.tasks[0] as unknown as Record<string, unknown>;
const subtaskRow = (id: string) => server.db.subtasks.find((row) => row.id === id);

beforeEach(() => {
  server.reset();
  client = createQueryClient();
});

afterEach(() => {
  act(() => {
    dismissAllToasts();
  });
  client.clear();
});

describe("a task field's Retry reads the task first", () => {
  const rename = (view: View) => () => {
    view.result.current.update({ id: TASK, patch: { title: "Renamed" } });
  };

  it("sends the change again when the server still holds the value it was made from", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "tasks", rename(view), () => undefined);

    expectReadById(calls, "tasks", "title, priority, due_date, description", TASK);
    expect(updates(calls, "tasks").map((call) => call.values)).toEqual([{ title: "Renamed" }]);
    expect(taskRow().title).toBe("Renamed");
  });

  it("does the same from the drawer's Retry", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "tasks", rename(view), () => undefined, "drawer");

    expectReadById(calls, "tasks", "title, priority, due_date, description", TASK);
    expect(updates(calls, "tasks")).toHaveLength(1);
  });

  it("sends nothing and shows the value when the failed save landed after all", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "tasks", rename(view), () => {
      taskRow().title = "Renamed";
    });

    expect(updates(calls, "tasks")).toEqual([]);
    expect(shownTask()?.title).toBe("Renamed");
    expect(errorToast(view.result.current.toasts)).toBeUndefined();
  });

  it("keeps a value changed elsewhere, shows it, and says so with no Retry", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "tasks", rename(view), () => {
      taskRow().title = "Their title";
    });

    expect(updates(calls, "tasks")).toEqual([]);
    expect(taskRow().title).toBe("Their title");
    expect(shownTask()?.title).toBe("Their title");
    expectChangedNotice(view);
    expect(view.result.current.saveError).toEqual({ message: CHANGED_ELSEWHERE });
  });

  it("sends only the fields not changed elsewhere", async () => {
    const view = await render();

    const calls = await failThenRetry(
      view,
      "tasks",
      () => {
        view.result.current.update({ id: TASK, patch: { title: "Renamed", priority: "high" } });
      },
      () => {
        taskRow().priority = "low";
      },
    );

    expect(updates(calls, "tasks").map((call) => call.values)).toEqual([{ title: "Renamed" }]);
    expect(taskRow()).toMatchObject({ title: "Renamed", priority: "low" });
    expect(shownTask()?.priority).toBe("low");
    expectChangedNotice(view);
  });

  it("says nothing of a field edited again while the read was out, and sends only the new edit", async () => {
    const view = await render();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    await failThenRetry(view, "tasks", rename(view), () => {
      taskRow().title = "Their title";
      server.state.intercept = (call) =>
        call.table === "tasks" && call.op === "select" ? held.then(() => undefined) : undefined;
    });
    act(() => {
      view.result.current.update({ id: TASK, patch: { title: "Newer" } });
    });
    release();
    await settled();

    expect(updates(server.calls, "tasks").map((call) => call.values)).toEqual([{ title: "Newer" }]);
    expect(taskRow().title).toBe("Newer");
    expect(shownTask()?.title).toBe("Newer");
    expect(errorToast(view.result.current.toasts)).toBeUndefined();
  });

  it.each([
    ["the read fails", () => failure(401)],
    ["the read finds a change elsewhere", undefined],
  ] as const)(
    "says nothing once the page has left the board, when %s after it left",
    async (_case, answer) => {
      const view = await render();
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });

      await failThenRetry(view, "tasks", rename(view), () => {
        taskRow().title = "Their title";
        server.state.intercept = (call) =>
          call.table === "tasks" && call.op === "select" ? held.then(() => answer?.()) : undefined;
      });
      // As the app does: the board's hooks go in the same render as the forgetting. Kept
      // mounted, a sealed cache drops each query they make, and they refetch in a loop.
      act(() => {
        forgetInMemory(client);
        view.unmount();
      });
      const left = renderHook(() => ({ toasts: useToasts(), saveError: useSaveError(TASK) }), {
        wrapper,
      });
      release();
      await settled();

      expect(left.result.current.toasts).toEqual([]);
      expect(left.result.current.saveError).toBeNull();
      expect(updates(server.calls, "tasks")).toEqual([]);
    },
  );

  it("sends only the new edit when the field was edited again while the read was out", async () => {
    const view = await render();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    // The server still holds "Plan", so the read finds the field as the change was made from.
    await failThenRetry(view, "tasks", rename(view), () => {
      server.state.intercept = (call) =>
        call.table === "tasks" && call.op === "select" ? held.then(() => undefined) : undefined;
    });
    act(() => {
      view.result.current.update({ id: TASK, patch: { title: "Newer" } });
    });
    release();
    await settled();

    expect(updates(server.calls, "tasks").map((call) => call.values)).toEqual([{ title: "Newer" }]);
    expect(taskRow().title).toBe("Newer");
  });

  it("says the task no longer exists when it was deleted elsewhere", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "tasks", rename(view), () => {
      server.db.tasks.length = 0;
    });

    expect(updates(calls, "tasks")).toEqual([]);
    await waitFor(() => {
      expect(view.result.current.saveError).toEqual({ message: "This task no longer exists." });
    });
  });

  it("sends nothing when the read fails, and keeps the Retry", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "tasks", rename(view), () => {
      failOnce((call) => call.table === "tasks" && call.op === "select");
    });

    expect(updates(calls, "tasks")).toEqual([]);
    const toast = errorToast(view.result.current.toasts);
    expect(toast?.message).toBe(CONNECTION);
    expect(toast?.action?.label).toBe("Retry");

    server.calls.length = 0;
    act(() => {
      toast?.action?.onAction();
      if (toast) dismissToast(toast.id);
    });
    await settled();
    expect(updates(server.calls, "tasks")).toHaveLength(1);
    expect(taskRow().title).toBe("Renamed");
  });
});

describe("a subtask's Retry reads the subtask first", () => {
  const rename = (view: View) => () => {
    view.result.current.subtaskWrites.rename(TASK, A, "Renamed");
  };

  it("sends a title again when the server still holds the old one", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "subtasks", rename(view), () => undefined);

    expectReadById(calls, "subtasks", "title, is_done, position", A);
    expect(updates(calls, "subtasks").map((call) => call.values)).toEqual([{ title: "Renamed" }]);
  });

  it("sends nothing when the failed rename landed after all", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "subtasks", rename(view), () => {
      const row = subtaskRow(A);
      if (row) row.title = "Renamed";
    });

    expect(updates(calls, "subtasks")).toEqual([]);
    expect(shownSubtask(A)?.title).toBe("Renamed");
    expect(errorToast(view.result.current.toasts)).toBeUndefined();
  });

  it("keeps a title changed elsewhere and says so", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "subtasks", rename(view), () => {
      const row = subtaskRow(A);
      if (row) row.title = "Their outline";
    });

    expect(updates(calls, "subtasks")).toEqual([]);
    expect(shownSubtask(A)?.title).toBe("Their outline");
    expectChangedNotice(view);
  });

  it("says the subtask no longer exists when it was deleted elsewhere", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "subtasks", rename(view), () => {
      server.db.subtasks = server.db.subtasks.filter((row) => row.id !== A);
    });

    expect(updates(calls, "subtasks")).toEqual([]);
    expect(errorToast(view.result.current.toasts)?.message).toBe("This subtask no longer exists.");
  });

  it("sends nothing when the read fails, and keeps the Retry", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "subtasks", rename(view), () => {
      failOnce((call) => call.table === "subtasks" && call.op === "select");
    });

    expect(updates(calls, "subtasks")).toEqual([]);
    expect(errorToast(view.result.current.toasts)?.action?.label).toBe("Retry");
  });
});

describe("a subtask move's Retry reads the list's order first", () => {
  // C, last, is moved between A and B.
  const move = (view: View) => () => {
    view.result.current.subtaskWrites.move(TASK, C, 1500);
  };

  it("moves the row again when it is still where it was", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "subtasks", move(view), () => undefined);

    expect(calls[0]).toMatchObject({ table: "subtasks", op: "select" });
    expect(calls[0]?.filters).toEqual([{ column: "task_id", op: "eq", value: TASK }]);
    expect(updates(calls, "subtasks").map((call) => call.values)).toEqual([{ position: 1500 }]);
  });

  it("moves it again after a re-space elsewhere kept the order", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "subtasks", move(view), () => {
      for (const [id, position] of [
        [A, 10],
        [B, 20],
        [C, 30],
      ] as const) {
        const row = subtaskRow(id);
        if (row) row.position = position;
      }
    });

    expect(updates(calls, "subtasks").map((call) => call.values)).toEqual([{ position: 15 }]);
  });

  it("plans the move from the numbers it read, not the ones this tab shows", async () => {
    const view = await render();

    // Between A and B is 2000 now: the number B has in this tab, where a plan from this tab's
    // numbers would put C after B.
    const calls = await failThenRetry(view, "subtasks", move(view), () => {
      for (const [id, position] of [
        [B, 3000],
        [C, 5000],
      ] as const) {
        const row = subtaskRow(id);
        if (row) row.position = position;
      }
    });

    expect(updates(calls, "subtasks").map((call) => call.values)).toEqual([{ position: 2000 }]);
    const order = [...server.db.subtasks].sort((a, b) => a.position - b.position);
    expect(order.map((row) => row.id)).toEqual([A, C, B]);
  });

  it("keeps the number this tab shows for a row another move of it is still placing", async () => {
    const view = await render();
    let release: () => void = () => undefined;
    const held = new Promise<undefined>((resolve) => {
      release = () => {
        resolve(undefined);
      };
    });

    await failThenRetry(view, "subtasks", move(view), () => {
      server.state.intercept = (call) =>
        writeTo("subtasks")(call) && call.filters.some((filter) => filter.value === A)
          ? held
          : undefined;
      act(() => {
        view.result.current.subtaskWrites.move(TASK, A, 3500);
      });
    });

    expect(shownSubtask(A)?.position).toBe(3500);
    release();
    await settled();
    expect(subtaskRow(A)?.position).toBe(3500);
    expect(subtaskRow(C)?.position).toBe(1500);
  });

  it("sends nothing when the failed move landed after all", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "subtasks", move(view), () => {
      const row = subtaskRow(C);
      if (row) row.position = 1500;
    });

    expect(updates(calls, "subtasks")).toEqual([]);
    expect(errorToast(view.result.current.toasts)).toBeUndefined();
  });

  it("says the subtask no longer exists when it was deleted elsewhere", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "subtasks", move(view), () => {
      server.db.subtasks = server.db.subtasks.filter((row) => row.id !== C);
    });

    expect(updates(calls, "subtasks")).toEqual([]);
    expect(errorToast(view.result.current.toasts)?.message).toBe("This subtask no longer exists.");
  });

  it("sends nothing when the read fails, and keeps the Retry", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "subtasks", move(view), () => {
      failOnce((call) => call.table === "subtasks" && call.op === "select");
    });

    expect(updates(calls, "subtasks")).toEqual([]);
    expect(errorToast(view.result.current.toasts)?.action?.label).toBe("Retry");
  });

  it("keeps a place the row was moved to elsewhere and says so", async () => {
    const view = await render();

    const calls = await failThenRetry(view, "subtasks", move(view), () => {
      const row = subtaskRow(C);
      if (row) row.position = 500;
    });

    expect(updates(calls, "subtasks")).toEqual([]);
    await waitFor(() => {
      expect(shownSubtask(C)?.position).toBe(500);
    });
    expectChangedNotice(view);
  });
});

describe.each([
  {
    kind: "member",
    table: "team_members",
    id: MEMBER,
    rename: (view: View) => view.result.current.memberWrites.rename(MEMBER, "Renamed"),
    renameTo: (view: View, name: string) => view.result.current.memberWrites.rename(MEMBER, name),
    shown: () =>
      client.getQueryData<{ id: string; name: string }[]>(queryKeys.members())?.[0]?.name,
    gone: "This person no longer exists.",
  },
  {
    kind: "label",
    table: "labels",
    id: LABEL,
    rename: (view: View) => view.result.current.labelWrites.rename(LABEL, "Renamed"),
    renameTo: (view: View, name: string) => view.result.current.labelWrites.rename(LABEL, name),
    shown: () => client.getQueryData<{ id: string; name: string }[]>(queryKeys.labels())?.[0]?.name,
    gone: "This label no longer exists.",
  },
])("a $kind rename's Retry reads the row first", ({ table, id, rename, renameTo, shown, gone }) => {
  const row = () =>
    (server.db[table as "labels"] as unknown as Record<string, unknown>[]).find((r) => r.id === id);

  it("sends only the new name when it was renamed again while the read was out", async () => {
    const view = await render();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });

    await failThenRetry(
      view,
      table,
      () => rename(view),
      () => {
        server.state.intercept = (call) =>
          call.table === table && call.op === "select" ? held.then(() => undefined) : undefined;
      },
    );
    act(() => {
      renameTo(view, "Newer");
    });
    release();
    await settled();

    expect(updates(server.calls, table).map((call) => call.values)).toEqual([{ name: "Newer" }]);
    expect(row()?.name).toBe("Newer");
  });

  it("sends the name again when the server still holds the old one", async () => {
    const view = await render();

    const calls = await failThenRetry(
      view,
      table,
      () => rename(view),
      () => undefined,
    );

    expectReadById(calls, table, "name, color", id);
    expect(updates(calls, table).map((call) => call.values)).toEqual([{ name: "Renamed" }]);
  });

  it("sends nothing when the failed rename landed after all", async () => {
    const view = await render();

    const calls = await failThenRetry(
      view,
      table,
      () => rename(view),
      () => {
        const saved = row();
        if (saved) saved.name = "Renamed";
      },
    );

    expect(updates(calls, table)).toEqual([]);
    expect(shown()).toBe("Renamed");
  });

  it("keeps a name changed elsewhere and says so", async () => {
    const view = await render();

    const calls = await failThenRetry(
      view,
      table,
      () => rename(view),
      () => {
        const saved = row();
        if (saved) saved.name = "Theirs";
      },
    );

    expect(updates(calls, table)).toEqual([]);
    expect(shown()).toBe("Theirs");
    expectChangedNotice(view);
  });

  it("says the row no longer exists when it was deleted elsewhere", async () => {
    const view = await render();

    const calls = await failThenRetry(
      view,
      table,
      () => rename(view),
      () => {
        const rows = server.db[table as "labels"] as unknown as Record<string, unknown>[];
        rows.splice(rows.indexOf(row() ?? {}), 1);
      },
    );

    expect(updates(calls, table)).toEqual([]);
    expect(errorToast(view.result.current.toasts)?.message).toBe(gone);
  });

  it("sends nothing when the read fails, and keeps the Retry", async () => {
    const view = await render();

    const calls = await failThenRetry(
      view,
      table,
      () => rename(view),
      () => {
        failOnce((call) => call.table === table && call.op === "select");
      },
    );

    expect(updates(calls, table)).toEqual([]);
    expect(errorToast(view.result.current.toasts)?.action?.label).toBe("Retry");
  });
});

describe("a Retry after a chain whose earlier edit saved", () => {
  /**
   * Holds the first write to `table`, makes the other edits while it is out (so each starts from
   * the one before's unsaved value), lets every edit but the last save and fails the last, runs
   * `elsewhere` (another tab), then presses the Retry and returns what it sent.
   */
  async function chainedRetry(
    view: View,
    table: string,
    edits: readonly (() => void)[],
    elsewhere: () => void,
  ) {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let writes = 0;
    server.state.intercept = (call) => {
      if (!writeTo(table)(call)) return undefined;
      writes += 1;
      if (writes === 1) return held.then(() => undefined);
      return writes < edits.length ? undefined : failure(503);
    };
    const [first, ...rest] = edits;
    if (first) act(first);
    await settled();
    for (const edit of rest) act(edit);
    release();
    await waitFor(() => {
      expect(errorToast(view.result.current.toasts)?.action?.label).toBe("Retry");
    });
    await settled();
    server.state.intercept = () => undefined;
    elsewhere();
    server.calls.length = 0;
    const toast = errorToast(view.result.current.toasts);
    act(() => {
      toast?.action?.onAction();
      if (toast) dismissToast(toast.id);
    });
    await settled();
    return [...server.calls];
  }

  /** The first of two edits saves and the second fails (see chainedRetry). */
  const savedThenRetry = (
    view: View,
    table: string,
    first: () => void,
    second: () => void,
    elsewhere: () => void,
  ) => chainedRetry(view, table, [first, second], elsewhere);

  const priority = (view: View, value: "low" | "high" | "urgent") => () => {
    view.result.current.update({ id: TASK, patch: { priority: value } });
  };

  it("sends a task's priority when nothing else changed it", async () => {
    const view = await render();

    const calls = await savedThenRetry(
      view,
      "tasks",
      priority(view, "high"),
      priority(view, "low"),
      () => undefined,
    );

    expect(updates(calls, "tasks").map((call) => call.values)).toEqual([{ priority: "low" }]);
    expect(taskRow().priority).toBe("low");
    expect(errorToast(view.result.current.toasts)).toBeUndefined();
  });

  it("moves a subtask again when nothing else moved it", async () => {
    const view = await render();

    // C, last, goes between A and B (saved), then to the top (failed).
    const calls = await savedThenRetry(
      view,
      "subtasks",
      () => {
        view.result.current.subtaskWrites.move(TASK, C, 1500);
      },
      () => {
        view.result.current.subtaskWrites.move(TASK, C, 500);
      },
      () => undefined,
    );

    expect(updates(calls, "subtasks")).toHaveLength(1);
    const placed = [...server.db.subtasks].sort((a, b) => a.position - b.position);
    expect(placed.map((row) => row.id)).toEqual([C, A, B]);
    expect(errorToast(view.result.current.toasts)).toBeUndefined();
  });

  it("counts only from the latest of two saved edits", async () => {
    const view = await render();

    // High and Low save, Urgent fails; another tab puts back High, which the first edit saved.
    const calls = await chainedRetry(
      view,
      "tasks",
      [priority(view, "high"), priority(view, "low"), priority(view, "urgent")],
      () => {
        taskRow().priority = "high";
      },
    );

    expect(updates(calls, "tasks")).toEqual([]);
    expect(taskRow().priority).toBe("high");
    expectChangedNotice(view);
  });

  it("keeps a task's priority put back elsewhere to the value before the saved edit", async () => {
    const view = await render();

    const calls = await savedThenRetry(
      view,
      "tasks",
      () => view.result.current.update({ id: TASK, patch: { priority: "high" } }),
      () => view.result.current.update({ id: TASK, patch: { priority: "low" } }),
      () => {
        taskRow().priority = "normal";
      },
    );

    expect(updates(calls, "tasks")).toEqual([]);
    expect(taskRow().priority).toBe("normal");
    expectChangedNotice(view);
  });

  it("keeps a task's title put back elsewhere", async () => {
    const view = await render();

    const calls = await savedThenRetry(
      view,
      "tasks",
      () => view.result.current.update({ id: TASK, patch: { title: "Draft" } }),
      () => view.result.current.update({ id: TASK, patch: { title: "Final" } }),
      () => {
        taskRow().title = "Plan";
      },
    );

    expect(updates(calls, "tasks")).toEqual([]);
    expect(taskRow().title).toBe("Plan");
    expectChangedNotice(view);
  });

  it("keeps a label's color put back elsewhere", async () => {
    const view = await render();

    const calls = await savedThenRetry(
      view,
      "labels",
      () => view.result.current.labelWrites.recolor(LABEL, "green", TASK),
      () => view.result.current.labelWrites.recolor(LABEL, "blue", TASK),
      () => {
        const label = server.db.labels[0];
        if (label) label.color = "orange";
      },
    );

    expect(updates(calls, "labels")).toEqual([]);
    expect(server.db.labels[0]?.color).toBe("orange");
    expectChangedNotice(view);
  });

  it("keeps a subtask's title put back elsewhere", async () => {
    const view = await render();

    const calls = await savedThenRetry(
      view,
      "subtasks",
      () => view.result.current.subtaskWrites.rename(TASK, A, "Draft"),
      () => view.result.current.subtaskWrites.rename(TASK, A, "Final"),
      () => {
        const row = subtaskRow(A);
        if (row) row.title = "Outline";
      },
    );

    expect(updates(calls, "subtasks")).toEqual([]);
    expect(subtaskRow(A)?.title).toBe("Outline");
    expectChangedNotice(view);
  });

  it("keeps a subtask put back elsewhere where it was before the saved move", async () => {
    const view = await render();

    // C, last, goes between A and B (saved), then to the top (failed); elsewhere it goes back.
    const calls = await savedThenRetry(
      view,
      "subtasks",
      () => {
        view.result.current.subtaskWrites.move(TASK, C, 1500);
      },
      () => {
        view.result.current.subtaskWrites.move(TASK, C, 500);
      },
      () => {
        const row = subtaskRow(C);
        if (row) row.position = 3000;
      },
    );

    expect(updates(calls, "subtasks")).toEqual([]);
    expect(subtaskRow(C)?.position).toBe(3000);
    expectChangedNotice(view);
  });

  it("counts nothing from an edit that settled before the next one started", async () => {
    const view = await render();
    act(() => {
      view.result.current.update({ id: TASK, patch: { priority: "high" } });
    });
    await waitFor(() => {
      expect(taskRow().priority).toBe("high");
    });
    await settled();

    const calls = await failThenRetry(
      view,
      "tasks",
      () => view.result.current.update({ id: TASK, patch: { priority: "low" } }),
      () => {
        taskRow().priority = "normal";
      },
    );

    expect(updates(calls, "tasks")).toEqual([]);
    expect(taskRow().priority).toBe("normal");
    expectChangedNotice(view);
  });
});

describe("a Retry after a chain of this tab's own edits that all failed", () => {
  /**
   * Holds the first write to `table`, makes the second edit while it is out (so it starts from
   * the first's unsaved value), fails both, then presses the Retry and returns what it sent.
   */
  async function chainThenRetry(view: View, table: string, first: () => void, second: () => void) {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.state.intercept = (call) =>
      writeTo(table)(call) ? held.then(() => failure(503)) : undefined;
    act(first);
    await settled();
    act(second);
    release();
    await waitFor(() => {
      expect(errorToast(view.result.current.toasts)?.action?.label).toBe("Retry");
    });
    await settled();
    server.state.intercept = () => undefined;
    server.calls.length = 0;
    const toast = errorToast(view.result.current.toasts);
    act(() => {
      toast?.action?.onAction();
      if (toast) dismissToast(toast.id);
    });
    await settled();
    return [...server.calls];
  }

  const noNotice = (view: View) => {
    expect(view.result.current.toasts.map((toast) => toast.message)).not.toContain(
      CHANGED_ELSEWHERE,
    );
  };

  it("sends a task's priority, chosen twice", async () => {
    const view = await render();

    const calls = await chainThenRetry(
      view,
      "tasks",
      () => view.result.current.update({ id: TASK, patch: { priority: "high" } }),
      () => view.result.current.update({ id: TASK, patch: { priority: "low" } }),
    );

    expect(updates(calls, "tasks").map((call) => call.values)).toEqual([{ priority: "low" }]);
    expect(taskRow().priority).toBe("low");
    noNotice(view);
  });

  it("sends a task's title, committed twice", async () => {
    const view = await render();

    const calls = await chainThenRetry(
      view,
      "tasks",
      () => view.result.current.update({ id: TASK, patch: { title: "Draft" } }),
      () => view.result.current.update({ id: TASK, patch: { title: "Final" } }),
    );

    expect(updates(calls, "tasks").map((call) => call.values)).toEqual([{ title: "Final" }]);
    expect(taskRow().title).toBe("Final");
    noNotice(view);
  });

  it("sends a label's color, picked twice from the drawer", async () => {
    const view = await render();

    const calls = await chainThenRetry(
      view,
      "labels",
      () => view.result.current.labelWrites.recolor(LABEL, "green", TASK),
      () => view.result.current.labelWrites.recolor(LABEL, "blue", TASK),
    );

    expect(updates(calls, "labels").map((call) => call.values)).toEqual([{ color: "blue" }]);
    expect(server.db.labels[0]?.color).toBe("blue");
    noNotice(view);
  });

  it("sends a subtask's title, renamed twice", async () => {
    const view = await render();

    const calls = await chainThenRetry(
      view,
      "subtasks",
      () => view.result.current.subtaskWrites.rename(TASK, A, "Draft"),
      () => view.result.current.subtaskWrites.rename(TASK, A, "Final"),
    );

    expect(updates(calls, "subtasks").map((call) => call.values)).toEqual([{ title: "Final" }]);
    expect(subtaskRow(A)?.title).toBe("Final");
    noNotice(view);
  });

  it("moves a subtask moved twice to where the second move put it", async () => {
    const view = await render();

    // C, last, goes between A and B, then to the top.
    const calls = await chainThenRetry(
      view,
      "subtasks",
      () => {
        view.result.current.subtaskWrites.move(TASK, C, 1500);
      },
      () => {
        view.result.current.subtaskWrites.move(TASK, C, 500);
      },
    );

    expect(updates(calls, "subtasks")).toHaveLength(1);
    const placed = [...server.db.subtasks].sort((a, b) => a.position - b.position);
    expect(placed.map((row) => row.id)).toEqual([C, A, B]);
    noNotice(view);
  });

  it("still says so when a value from outside the chain was saved elsewhere", async () => {
    const view = await render();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.state.intercept = (call) =>
      writeTo("tasks")(call) ? held.then(() => failure(503)) : undefined;
    act(() => {
      view.result.current.update({ id: TASK, patch: { priority: "high" } });
    });
    await settled();
    act(() => {
      view.result.current.update({ id: TASK, patch: { priority: "low" } });
    });
    release();
    await waitFor(() => {
      expect(errorToast(view.result.current.toasts)?.action?.label).toBe("Retry");
    });
    await settled();
    server.state.intercept = () => undefined;
    taskRow().priority = "urgent";
    server.calls.length = 0;
    const toast = errorToast(view.result.current.toasts);
    act(() => {
      toast?.action?.onAction();
      if (toast) dismissToast(toast.id);
    });
    await settled();

    expect(updates(server.calls, "tasks")).toEqual([]);
    expect(taskRow().priority).toBe("urgent");
    expectChangedNotice(view);
  });
});
