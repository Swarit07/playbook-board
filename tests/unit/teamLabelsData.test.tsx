import { QueryClientProvider, useIsMutating, type QueryClient } from "@tanstack/react-query";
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
  RAW,
  type Call,
  type Result,
} from "./helpers/fakeServer";

const server = createFakeServer();
vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: server.client } }));

const { useMembers, useTaskAssignees, useMemberWrites, useAssigneeWrites } =
  await import("../../src/features/team/data/useMembers");
const { useLabels, useTaskLabels, useLabelWrites, useTaskLabelWrites } =
  await import("../../src/features/labels/data/useLabels");
const { taskMutationKey } = await import("../../src/features/board/data/mutationSupport");
const { useTaskSaveStatus } = await import("../../src/features/board/data/useTaskSaveStatus");
const { pendingDeletes } = await import("../../src/features/board/data/pendingDeletes");
const { useSaveError } = await import("../../src/features/board/data/saveFailures");

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T1 = uuid(1);
const T2 = uuid(2);
const ADA = uuid(11);
const BO = uuid(12);
const CY = uuid(13);
const BUG = uuid(21);
const UI = uuid(22);

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function seed() {
  const at = (n: number) => `2026-12-0${String(n)}T00:00:00Z`;
  server.db.tasks.push({ id: T1 }, { id: T2 });
  server.db.team_members.push(
    { id: ADA, name: "Ada", color: "blue", user_id: "guest-1", created_at: at(1) },
    { id: BO, name: "Bo", color: "green", user_id: "guest-1", created_at: at(2) },
    { id: CY, name: "Cy", color: "amber", user_id: "guest-1", created_at: at(3) },
  );
  server.db.labels.push(
    { id: BUG, name: "Bug", color: "orange", user_id: "guest-1", created_at: at(1) },
    { id: UI, name: "UI", color: "violet", user_id: "guest-1", created_at: at(2) },
  );
  server.db.task_assignees.push(
    { task_id: T1, member_id: ADA, user_id: "guest-1" },
    { task_id: T2, member_id: ADA, user_id: "guest-1" },
    { task_id: T2, member_id: BO, user_id: "guest-1" },
  );
  server.db.task_labels.push({ task_id: T1, label_id: BUG, user_id: "guest-1" });
  client.setQueryData(queryKeys.tasks(), [{ id: T1 }, { id: T2 }]);
}

function useEverything() {
  return {
    members: useMembers(),
    assignees: useTaskAssignees(),
    labels: useLabels(),
    taskLabels: useTaskLabels(),
    memberWrites: useMemberWrites(),
    labelWrites: useLabelWrites(),
    assigneeWrites: useAssigneeWrites(),
    taskLabelWrites: useTaskLabelWrites(),
    toasts: useToasts(),
    saveT1: useTaskSaveStatus(T1),
    drawerT1: useSaveError(T1),
    taskWrites: useIsMutating({ mutationKey: taskMutationKey }),
  };
}

async function mount() {
  const view = renderHook(useEverything, { wrapper });
  await waitFor(() => {
    expect(view.result.current.members.isPending).toBe(false);
    expect(view.result.current.assignees.isPending).toBe(false);
    expect(view.result.current.labels.isPending).toBe(false);
    expect(view.result.current.taskLabels.isPending).toBe(false);
  });
  server.calls.length = 0;
  return view;
}

type View = Awaited<ReturnType<typeof mount>>;

/** Waits until every write has settled and the refetches they started have landed. */
async function settled() {
  await waitFor(() => {
    expect(client.isMutating()).toBe(0);
    expect(client.isFetching()).toBe(0);
  });
}

const names = (view: View) => view.result.current.members.members.map((m) => m.name);
const labelNames = (view: View) => view.result.current.labels.labels.map((l) => l.name);
const assigned = (view: View, task: string) =>
  [...(view.result.current.assignees.assignees.get(task) ?? [])].sort();
const labelled = (view: View, task: string) =>
  [...(view.result.current.taskLabels.taskLabels.get(task) ?? [])].sort();
/** Calls set as the picker will: with the selection it rendered as `shown`. */
const pickAssignees = (view: View, taskId: string, next: string[]) => {
  view.result.current.assigneeWrites.set(taskId, next, assigned(view, taskId));
};
const pickLabels = (view: View, taskId: string, next: string[]) => {
  view.result.current.taskLabelWrites.set(taskId, next, labelled(view, taskId));
};
const toastText = (view: View) => view.result.current.toasts.map((t) => t.message);
const lastToast = (view: View) => view.result.current.toasts.at(-1);

/** Answers the first request matching `match` with `answer`; the rest reach the database. */
function once(match: (call: Call) => boolean, answer: () => Result | Promise<Result>) {
  let used = false;
  server.state.intercept = (call) => {
    if (used || !match(call)) return undefined;
    used = true;
    return answer();
  };
}

const isWrite = (table: string, op: Call["op"]) => (call: Call) =>
  call.table === table && call.op === op;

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
  it("load the four tables whole, with explicit columns, in the components' shapes", async () => {
    const view = renderHook(useEverything, { wrapper });
    await waitFor(() => {
      expect(names(view)).toEqual(["Ada", "Bo", "Cy"]);
    });
    await waitFor(() => {
      expect(assigned(view, T2)).toEqual([ADA, BO].sort());
    });
    expect(labelNames(view)).toEqual(["Bug", "UI"]);
    expect(labelled(view, T1)).toEqual([BUG]);
    const reads = server.calls.filter((call) => call.op === "select");
    expect(reads.map((r) => [r.table, r.columns, r.filters.length])).toEqual(
      expect.arrayContaining([
        ["team_members", "id, user_id, name, color, created_at", 0],
        ["labels", "id, user_id, name, color, created_at", 0],
        ["task_assignees", "task_id, member_id", 0],
        ["task_labels", "task_id, label_id", 0],
      ]),
    );
  });

  it("map a failed load to fixed copy, never the raw text", async () => {
    server.state.intercept = (call) =>
      call.table === "team_members" ? failure(500, "XX000") : undefined;
    const view = renderHook(() => useMembers(), { wrapper });
    await waitFor(
      () => {
        expect(view.result.current.error).not.toBeNull();
      },
      { timeout: 4000 },
    );
    expect(view.result.current.error?.message).toBe(
      "Could not load your board. Reload to try again.",
    );
    expect(view.result.current.error?.message).not.toContain(RAW);
  });
});

describe("the shared task write key", () => {
  it("gives member, label and join writes the task scope, and the leave prompt counts them", async () => {
    const view = await mount();
    const held = deferred<Result>();
    server.state.intercept = () => held.promise;
    act(() => {
      view.result.current.memberWrites.add({ name: "Dee", color: "gray" });
      view.result.current.labelWrites.recolor(BUG, "blue");
      pickAssignees(view, T1, [ADA, BO]);
    });
    await waitFor(() => {
      expect(view.result.current.taskWrites).toBe(3);
    });
    const mutations = client.getMutationCache().getAll();
    expect(mutations).toHaveLength(3);
    for (const mutation of mutations) expect(mutation.options.scope?.id).toBe("task-writes");
    // Only the join write is for a task, so only it lights that task's save indicator.
    expect(view.result.current.saveT1).toBe("saving");
    server.state.intercept = () => undefined;
    held.resolve(failure(500));
    await settled();
  });

  it("a member write alone does not light any task's save indicator", async () => {
    const view = await mount();
    const held = deferred<Result>();
    server.state.intercept = () => held.promise;
    act(() => {
      view.result.current.memberWrites.rename(ADA, "Ada L");
    });
    await waitFor(() => {
      expect(view.result.current.taskWrites).toBe(1);
    });
    expect(view.result.current.saveT1).toBe("idle");
    server.state.intercept = () => undefined;
    held.resolve(failure(500));
    await settled();
  });
});

describe("member writes", () => {
  it("add shows at once and sends only id, name and color", async () => {
    const view = await mount();
    let id: string | null = null;
    act(() => {
      id = view.result.current.memberWrites.add({ name: "  Dee  ", color: "gray" });
    });
    await waitFor(() => {
      expect(names(view)).toEqual(["Ada", "Bo", "Cy", "Dee"]);
    });
    await settled();
    expect(server.writes()).toHaveLength(1);
    expect(server.writes()[0]?.values).toEqual({ id, name: "Dee", color: "gray" });
    expect(server.db.team_members.map((m) => m.name)).toContain("Dee");
    expect(toastText(view)).toEqual([]);
  });

  it("refuses an invalid name or color without sending", async () => {
    const view = await mount();
    act(() => {
      expect(view.result.current.memberWrites.add({ name: "   ", color: "gray" })).toBeNull();
      expect(
        view.result.current.memberWrites.add({ name: "x".repeat(61), color: "gray" }),
      ).toBeNull();
      expect(view.result.current.memberWrites.add({ name: "Dee", color: "pink" })).toBeNull();
      expect(view.result.current.memberWrites.rename(ADA, "")).toBe(false);
    });
    expect(server.calls).toHaveLength(0);
  });

  it("a failed add rolls back exactly and Retry saves it", async () => {
    const view = await mount();
    once(isWrite("team_members", "insert"), () => failure(503));
    act(() => {
      view.result.current.memberWrites.add({ name: "Dee", color: "gray" });
    });
    await settled();
    expect(names(view)).toEqual(["Ada", "Bo", "Cy"]);
    expect(lastToast(view)?.message).toBe("Could not add the person. Retry in a moment.");
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(names(view)).toEqual(["Ada", "Bo", "Cy", "Dee"]);
    expect(server.db.team_members).toHaveLength(4);
  });

  it("an add that timed out but committed ends saved after Retry, without a duplicate", async () => {
    const view = await mount();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    once(isWrite("team_members", "insert"), () => {
      // The row is saved, but the answer never comes.
      server.db.team_members.push({
        id: (server.calls.at(-1)?.values as { id: string }).id,
        name: "Dee",
        color: "gray",
        created_at: "2026-12-09T00:00:00Z",
      });
      return new Promise<Result>(() => undefined);
    });
    act(() => {
      view.result.current.memberWrites.add({ name: "Dee", color: "gray" });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS);
    });
    await waitFor(() => {
      expect(lastToast(view)?.message).toBe(
        "Could not add the person. Check your connection and retry.",
      );
    });
    vi.useRealTimers();
    await settled();
    // The settle refetch already shows the saved row; Retry is then a no-op.
    expect(names(view)).toEqual(["Ada", "Bo", "Cy", "Dee"]);
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(server.db.team_members.filter((m) => m.name === "Dee")).toHaveLength(1);
  });

  it("a duplicate id on Retry reads the row back and counts as saved", async () => {
    const view = await mount();
    once(isWrite("team_members", "insert"), () => {
      const row = server.calls.at(-1)?.values as { id: string; name: string; color: string };
      server.db.team_members.push({ ...row, created_at: "2026-12-09T00:00:00Z" });
      return failure(0);
    });
    act(() => {
      view.result.current.memberWrites.add({ name: "Dee", color: "gray" });
    });
    // Answer lost, rollback first; then the refetch lands. Retry would send the same id.
    await settled();
    // Retry while this tab has not seen the saved row: it sends the same id again.
    act(() => {
      client.setQueryData(queryKeys.members(), (rows: { name: string }[] | undefined) =>
        rows?.filter((row) => row.name !== "Dee"),
      );
      lastToast(view)?.action?.onAction();
    });
    await settled();
    const inserts = server.writes().filter((c) => c.op === "insert");
    expect(inserts).toHaveLength(2);
    expect(toastText(view).filter((m) => m.startsWith("Could not add"))).toHaveLength(1);
    expect(server.db.team_members.filter((m) => m.name === "Dee")).toHaveLength(1);
  });

  it("a rename that matches no row says the person is gone, with no Retry", async () => {
    const view = await mount();
    server.db.team_members = server.db.team_members.filter((m) => m.id !== BO);
    act(() => {
      view.result.current.memberWrites.rename(BO, "Bob");
    });
    await settled();
    expect(lastToast(view)?.message).toBe("This person no longer exists.");
    expect(lastToast(view)?.action).toBeUndefined();
    expect(names(view)).toEqual(["Ada", "Cy"]);
  });

  it("stale rename: a held first rename that fails late changes nothing", async () => {
    const view = await mount();
    const held = deferred<Result>();
    once(isWrite("team_members", "update"), () => held.promise);
    act(() => {
      view.result.current.memberWrites.rename(ADA, "First");
    });
    act(() => {
      view.result.current.memberWrites.rename(ADA, "Second");
    });
    // The second waits behind the first; the first now fails late.
    held.resolve(failure(503));
    await settled();
    expect(names(view)[0]).toBe("Second");
    expect(server.db.team_members[0]?.name).toBe("Second");
    expect(toastText(view)).toEqual([]);
  });

  it("stale rename Retry: an old toast's Retry never overwrites a newer name", async () => {
    const view = await mount();
    once(isWrite("team_members", "update"), () => failure(503));
    act(() => {
      view.result.current.memberWrites.rename(ADA, "First");
    });
    await settled();
    const oldRetry = lastToast(view)?.action?.onAction;
    act(() => {
      view.result.current.memberWrites.rename(ADA, "Second");
    });
    await settled();
    server.calls.length = 0;
    act(() => {
      oldRetry?.();
    });
    await settled();
    expect(server.writes()).toHaveLength(0);
    expect(server.db.team_members[0]?.name).toBe("Second");
  });

  it("remove takes the person off every task at once and refreshes their activity", async () => {
    const view = await mount();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    act(() => {
      view.result.current.memberWrites.remove(ADA);
    });
    await waitFor(() => {
      expect(names(view)).toEqual(["Bo", "Cy"]);
    });
    expect(assigned(view, T1)).toEqual([]);
    expect(assigned(view, T2)).toEqual([BO]);
    await settled();
    expect(server.db.task_assignees).toEqual([expect.objectContaining({ member_id: BO })]);
    for (const task of [T1, T2]) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.taskActivity(task) });
    }
  });

  it("a failed remove puts the person and every assignment back, and Retry removes them", async () => {
    const view = await mount();
    once(isWrite("team_members", "delete"), () => failure(503));
    act(() => {
      view.result.current.memberWrites.remove(ADA);
    });
    await settled();
    expect(names(view)).toEqual(["Ada", "Bo", "Cy"]);
    expect(assigned(view, T1)).toEqual([ADA]);
    expect(assigned(view, T2)).toEqual([ADA, BO].sort());
    expect(lastToast(view)?.message).toBe("Could not remove the person. Retry in a moment.");
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(names(view)).toEqual(["Bo", "Cy"]);
  });

  it("stale remove Retry: once the person is removed again, the old Retry sends nothing", async () => {
    const view = await mount();
    once(isWrite("team_members", "delete"), () => failure(503));
    act(() => {
      view.result.current.memberWrites.remove(ADA);
    });
    await settled();
    const oldRetry = lastToast(view)?.action?.onAction;
    act(() => {
      view.result.current.memberWrites.remove(ADA);
    });
    await settled();
    server.calls.length = 0;
    act(() => {
      oldRetry?.();
    });
    await settled();
    expect(server.writes()).toHaveLength(0);
  });

  it("a member removed while an assignment for them is still queued ends consistent", async () => {
    const view = await mount();
    const held = deferred<Result>();
    // Hold the assignment's first request (its read) so the removal queues behind it.
    once(
      (call) => call.table === "task_assignees",
      () => held.promise,
    );
    act(() => {
      pickAssignees(view, T1, [ADA, CY]);
    });
    act(() => {
      view.result.current.memberWrites.remove(CY);
    });
    expect(assigned(view, T1)).toEqual([ADA]);
    held.resolve({ data: [{ member_id: ADA }], error: null, status: 200 });
    await settled();
    expect(assigned(view, T1)).toEqual([ADA]);
    expect(server.db.task_assignees.filter((r) => r.task_id === T1)).toEqual([
      expect.objectContaining({ member_id: ADA }),
    ]);
    expect(toastText(view)).toEqual([]);
  });

  it("a failed assignment queued before a removal never brings the removed person back", async () => {
    const view = await mount();
    const assignment = deferred<Result>();
    const removal = deferred<Result | undefined>();
    let assignmentHeld = false;
    server.state.intercept = (call) => {
      if (call.table === "task_assignees" && !assignmentHeld) {
        assignmentHeld = true;
        return assignment.promise;
      }
      if (isWrite("team_members", "delete")(call)) {
        return removal.promise.then((answer) => answer ?? undefined) as Promise<Result>;
      }
      return undefined;
    };
    act(() => {
      pickAssignees(view, T2, [BO]);
    });
    act(() => {
      view.result.current.memberWrites.remove(ADA);
    });
    // T2 had Ada and Bo. The change fails while Ada's removal is still unanswered: its rollback
    // restores Bo only, never the removed Ada, and nothing has refetched yet to hide it.
    assignment.resolve(failure(503));
    await waitFor(() => {
      expect(toastText(view)).toContain(
        "Could not save all of the assignee changes. Retry in a moment.",
      );
    });
    expect(assigned(view, T2)).toEqual([BO]);
    expect(names(view)).not.toContain("Ada");
    server.state.intercept = () => undefined;
    removal.resolve(undefined);
    await settled();
    expect(names(view)).not.toContain("Ada");
    expect(assigned(view, T2)).toEqual([BO]);
  });
});

describe("label writes", () => {
  it("refuses a name already used, ignoring case, before sending", async () => {
    const view = await mount();
    act(() => {
      expect(view.result.current.labelWrites.add({ name: "bug", color: "blue" })).toBeNull();
      expect(view.result.current.labelWrites.rename(UI, "BUG")).toBe(false);
      expect(view.result.current.taskLabelWrites.createAndAttach(T1, " Ui ")).toBe(false);
    });
    expect(server.calls).toHaveLength(0);
    // Renaming a label to its own name in another case is allowed.
    act(() => {
      expect(view.result.current.labelWrites.rename(UI, "ui")).toBe(true);
    });
    await settled();
    expect(labelNames(view)).toEqual(["Bug", "ui"]);
  });

  it("a name taken on the server is said plainly, rolled back, with no Retry", async () => {
    const view = await mount();
    server.db.labels.push({
      id: uuid(29),
      name: "Docs",
      color: "gray",
      created_at: "2026-12-05T00:00:00Z",
    });
    act(() => {
      view.result.current.labelWrites.add({ name: "docs", color: "blue" });
    });
    await settled();
    expect(lastToast(view)?.message).toBe("A label with that name already exists.");
    expect(lastToast(view)?.action).toBeUndefined();
    // The refetch shows the server's label; the refused one is gone.
    expect(labelNames(view)).toEqual(["Bug", "UI", "Docs"]);
  });

  it("a rename refused by the unique index rolls back with fixed copy", async () => {
    const view = await mount();
    server.db.labels.push({
      id: uuid(29),
      name: "Docs",
      color: "gray",
      created_at: "2026-12-05T00:00:00Z",
    });
    act(() => {
      view.result.current.labelWrites.rename(UI, "DOCS");
    });
    await settled();
    expect(lastToast(view)?.message).toBe("A label with that name already exists.");
    expect(server.db.labels.find((l) => l.id === UI)?.name).toBe("UI");
    expect(labelNames(view)).toContain("UI");
  });

  it("stale recolor: a held first recolor that fails late changes nothing", async () => {
    const view = await mount();
    const held = deferred<Result>();
    once(isWrite("labels", "update"), () => held.promise);
    act(() => {
      view.result.current.labelWrites.recolor(BUG, "blue");
    });
    act(() => {
      view.result.current.labelWrites.recolor(BUG, "green");
    });
    held.resolve(failure(503));
    await settled();
    expect(view.result.current.labels.labels[0]?.color).toBe("green");
    expect(toastText(view)).toEqual([]);
  });

  it("a recolor and a rename of one label fail and retry separately", async () => {
    const view = await mount();
    once(isWrite("labels", "update"), () => failure(503));
    act(() => {
      view.result.current.labelWrites.recolor(BUG, "blue");
    });
    await settled();
    expect(lastToast(view)?.message).toBe("Could not change the label's color. Retry in a moment.");
    expect(view.result.current.labels.labels[0]?.color).toBe("orange");
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(server.db.labels[0]?.color).toBe("blue");
  });

  it("delete takes the label off every task at once; a failure puts it all back", async () => {
    const view = await mount();
    const held = deferred<Result>();
    once(isWrite("labels", "delete"), () => held.promise);
    act(() => {
      view.result.current.labelWrites.remove(BUG);
    });
    await waitFor(() => {
      expect(labelled(view, T1)).toEqual([]);
    });
    held.resolve(failure(503));
    await settled();
    expect(labelled(view, T1)).toEqual([BUG]);
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(labelNames(view)).toEqual(["UI"]);
    expect(server.db.task_labels).toEqual([]);
  });
});

describe("join writes", () => {
  it("send only the difference, as one delete and one insert that skips duplicates", async () => {
    const view = await mount();
    act(() => {
      pickAssignees(view, T2, [BO, CY]);
    });
    await waitFor(() => {
      expect(assigned(view, T2)).toEqual([BO, CY].sort());
    });
    await settled();
    const writes = server.writes();
    expect(writes).toHaveLength(2);
    expect(writes[0]).toMatchObject({
      op: "delete",
      filters: [
        { column: "task_id", op: "eq", value: T2 },
        { column: "member_id", op: "in", value: [ADA] },
      ],
    });
    expect(writes[1]).toMatchObject({
      op: "upsert",
      values: [{ task_id: T2, member_id: CY }],
      options: { onConflict: "task_id,member_id", ignoreDuplicates: true },
    });
    expect(JSON.stringify(writes)).not.toContain("user_id");
  });

  it("send nothing when the set does not change, and drop unknown ids", async () => {
    const view = await mount();
    act(() => {
      pickAssignees(view, T2, [BO, ADA, uuid(99)]);
      pickLabels(view, T1, [BUG, BUG]);
    });
    await settled();
    expect(server.calls).toHaveLength(0);
  });

  it("refuse a task waiting to be deleted", async () => {
    const view = await mount();
    pendingDeletes(client).set(T1, { phase: "sending" });
    act(() => {
      pickAssignees(view, T1, [BO]);
    });
    await settled();
    expect(server.calls).toHaveLength(0);
    pendingDeletes(client).remove(T1);
  });

  it("a half-applied change rolls this task back, shows the server, and Retry converges", async () => {
    const view = await mount();
    once(isWrite("task_assignees", "upsert"), () => failure(503));
    act(() => {
      pickAssignees(view, T2, [BO, CY]);
    });
    await settled();
    // The delete of Ada landed, the insert of Cy did not: the card shows what the server holds.
    expect(assigned(view, T2)).toEqual([BO]);
    expect(lastToast(view)?.message).toBe(
      "Could not save all of the assignee changes. Retry in a moment.",
    );
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(assigned(view, T2)).toEqual([BO, CY].sort());
    expect(
      server.db.task_assignees
        .filter((r) => r.task_id === T2)
        .map((r) => r.member_id)
        .sort(),
    ).toEqual([BO, CY].sort());
  });

  it("a change that timed out but committed ends correct after Retry", async () => {
    const view = await mount();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    once(isWrite("task_labels", "upsert"), () => {
      server.db.task_labels.push({ task_id: T1, label_id: UI, user_id: "guest-1" });
      return new Promise<Result>(() => undefined);
    });
    act(() => {
      pickLabels(view, T1, [BUG, UI]);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS);
    });
    await waitFor(() => {
      expect(lastToast(view)?.message).toBe(
        "Could not save all of the label changes. Check your connection and retry.",
      );
    });
    vi.useRealTimers();
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(labelled(view, T1)).toEqual([BUG, UI].sort());
    expect(server.db.task_labels.filter((r) => r.task_id === T1)).toHaveLength(2);
  });

  it("tell a gone task from a gone member, with no Retry", async () => {
    const view = await mount();
    server.db.tasks = server.db.tasks.filter((t) => t.id !== T1);
    act(() => {
      pickAssignees(view, T1, [ADA, BO]);
    });
    await settled();
    expect(lastToast(view)?.message).toBe("This task no longer exists.");
    expect(lastToast(view)?.action).toBeUndefined();

    server.db.tasks.push({ id: T1 });
    server.db.team_members = server.db.team_members.filter((m) => m.id !== CY);
    act(() => {
      pickAssignees(view, T2, [ADA, BO, CY]);
    });
    await settled();
    expect(lastToast(view)?.message).toBe(
      "A person in this change no longer exists, so it was not fully saved.",
    );
    expect(lastToast(view)?.action).toBeUndefined();
    expect(assigned(view, T2)).toEqual([ADA, BO].sort());
  });

  it("stale join: a held first change that fails late leaves the later change to the same ids", async () => {
    const view = await mount();
    const held = deferred<Result>();
    once(isWrite("task_assignees", "upsert"), () => held.promise);
    act(() => {
      view.result.current.assigneeWrites.set(T1, [ADA, BO], [ADA]);
    });
    // The user then takes Ada and Bo off and adds Cy, from what the picker now shows.
    await waitFor(() => {
      expect(assigned(view, T1)).toEqual([ADA, BO].sort());
    });
    act(() => {
      view.result.current.assigneeWrites.set(T1, [CY], [ADA, BO]);
    });
    held.resolve(failure(503));
    await settled();
    expect(assigned(view, T1)).toEqual([CY]);
    expect(
      server.db.task_assignees.filter((r) => r.task_id === T1).map((r) => r.member_id),
    ).toEqual([CY]);
    expect(toastText(view)).toEqual([]);
  });
  it("a failure undoes only its own task, never a concurrent write", async () => {
    const view = await mount();
    const held = deferred<Result>();
    once(
      (call) => call.table === "task_assignees",
      () => held.promise,
    );
    act(() => {
      pickAssignees(view, T1, [ADA, BO]);
      pickAssignees(view, T2, [CY]);
      view.result.current.labelWrites.rename(UI, "Design");
    });
    held.resolve(failure(503));
    await settled();
    expect(assigned(view, T1)).toEqual([ADA]);
    expect(assigned(view, T2)).toEqual([CY]);
    expect(labelNames(view)).toEqual(["Bug", "Design"]);
  });

  it("writes reach the server in the order they were made", async () => {
    const view = await mount();
    const held = deferred<Result>();
    once(isWrite("team_members", "insert"), () => held.promise);
    const made = { id: "" };
    act(() => {
      made.id = view.result.current.memberWrites.add({ name: "Dee", color: "gray" }) ?? "";
    });
    const { id } = made;
    act(() => {
      pickAssignees(view, T1, [ADA, id]);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(server.calls.map((c) => c.table)).toEqual(["team_members"]);
    held.resolve({ data: [{ id }], error: null, status: 201 });
    server.db.team_members.push({
      id: id,
      name: "Dee",
      color: "gray",
      created_at: "2026-12-09T00:00:00Z",
    });
    await settled();
    expect(assigned(view, T1)).toEqual([ADA, id].sort());
  });
});

describe("create and attach", () => {
  it("creates the member and assigns them to the task, ids planned up front", async () => {
    const view = await mount();
    act(() => {
      expect(view.result.current.assigneeWrites.createAndAttach(T1, "Dee")).toBe(true);
    });
    await waitFor(() => {
      expect(assigned(view, T1)).toHaveLength(2);
    });
    const dee = view.result.current.members.members.find((m) => m.name === "Dee");
    expect(assigned(view, T1)).toEqual([ADA, dee?.id ?? ""].sort());
    await settled();
    expect(server.writes().map((c) => [c.table, c.op])).toEqual([
      ["team_members", "insert"],
      ["task_assignees", "upsert"],
    ]);
    expect(server.writes()[1]?.values).toEqual([{ task_id: T1, member_id: dee?.id }]);
  });

  it("if the attach fails, the new label stays and only the attach rolls back", async () => {
    const view = await mount();
    once(isWrite("task_labels", "upsert"), () => failure(503));
    act(() => {
      view.result.current.taskLabelWrites.createAndAttach(T1, "Docs");
    });
    await settled();
    expect(labelNames(view)).toEqual(["Bug", "UI", "Docs"]);
    expect(labelled(view, T1)).toEqual([BUG]);
    expect(lastToast(view)?.message).toBe(
      "Could not add the new label to the task. Retry in a moment.",
    );
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(labelled(view, T1)).toHaveLength(2);
    expect(server.db.labels.filter((l) => l.name === "Docs")).toHaveLength(1);
  });

  it("if the create fails, both are undone and Retry does both", async () => {
    const view = await mount();
    once(isWrite("team_members", "insert"), () => failure(503));
    act(() => {
      view.result.current.assigneeWrites.createAndAttach(T1, "Dee");
    });
    await settled();
    expect(names(view)).toEqual(["Ada", "Bo", "Cy"]);
    expect(assigned(view, T1)).toEqual([ADA]);
    expect(server.writes().map((c) => c.op)).toEqual(["insert"]);
    expect(lastToast(view)?.message).toBe("Could not add the person. Retry in a moment.");
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(names(view)).toContain("Dee");
    expect(assigned(view, T1)).toHaveLength(2);
  });
});

describe("before the lists load", () => {
  /** Mounts with one table's first load held open, or failing. */
  async function mountWith(table: string, answer: () => Promise<Result> | Result) {
    server.state.intercept = (call) =>
      call.table === table && call.op === "select" ? answer() : undefined;
    const view = renderHook(useEverything, { wrapper });
    await waitFor(() => {
      expect(view.result.current.taskLabels.isPending).toBe(false);
    });
    return view;
  }

  for (const [table, how] of [
    ["team_members", "still loading"],
    ["team_members", "failed"],
    ["labels", "still loading"],
    ["labels", "failed"],
    ["task_assignees", "still loading"],
  ] as const) {
    it(`sends nothing while ${table} is ${how}`, async () => {
      const view = await mountWith(table, () =>
        how === "failed" ? failure(500) : new Promise<Result>(() => undefined),
      );
      if (how === "failed") {
        await waitFor(
          () => {
            const state =
              table === "labels" ? view.result.current.labels : view.result.current.members;
            expect(state.error).not.toBeNull();
          },
          { timeout: 4000 },
        );
      }
      server.calls.length = 0;
      const people = table !== "labels";
      act(() => {
        if (people) {
          pickAssignees(view, T1, [ADA, BO]);
          expect(view.result.current.assigneeWrites.createAndAttach(T1, "Dee")).toBe(false);
        } else {
          pickLabels(view, T1, [BUG, UI]);
          expect(view.result.current.taskLabelWrites.createAndAttach(T1, "Docs")).toBe(false);
        }
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(server.writes()).toEqual([]);
      expect(server.db.task_assignees.filter((r) => r.task_id === T1)).toHaveLength(1);
      expect(server.db.task_labels.filter((r) => r.task_id === T1)).toHaveLength(1);
    });
  }
});

describe("create and attach that timed out after saving", () => {
  for (const kind of ["members", "labels"] as const) {
    it(`Retry attaches the saved ${kind === "members" ? "member" : "label"} once`, async () => {
      const view = await mount();
      const table = kind === "members" ? "team_members" : "labels";
      vi.useFakeTimers({ shouldAdvanceTime: true });
      once(isWrite(table, "insert"), () => {
        const row = server.calls.at(-1)?.values as Record<string, string>;
        server.db[table].push({ ...row, created_at: "2026-12-09T00:00:00Z" });
        return new Promise<Result>(() => undefined);
      });
      act(() => {
        if (kind === "members") view.result.current.assigneeWrites.createAndAttach(T1, "Dee");
        else view.result.current.taskLabelWrites.createAndAttach(T1, "Docs");
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS);
      });
      await waitFor(() => {
        expect(lastToast(view)?.action).toBeDefined();
      });
      vi.useRealTimers();
      await settled();
      // The refetch lists the saved row; Retry now attaches it.
      act(() => {
        lastToast(view)?.action?.onAction();
      });
      await settled();
      const joins = kind === "members" ? server.db.task_assignees : server.db.task_labels;
      const name = kind === "members" ? "Dee" : "Docs";
      const saved = server.db[table].filter((r) => r.name === name);
      expect(saved).toHaveLength(1);
      const column = kind === "members" ? "member_id" : "label_id";
      expect(joins.filter((r) => r.task_id === T1 && r[column] === saved[0]?.id)).toHaveLength(1);
      expect(kind === "members" ? assigned(view, T1) : labelled(view, T1)).toContain(saved[0]?.id);
    });
  }

  for (const kind of ["members", "labels"] as const) {
    it(`an old create Retry does not re-add a ${kind === "members" ? "member" : "label"} assigned and then taken off`, async () => {
      const view = await mount();
      const table = kind === "members" ? "team_members" : "labels";
      const name = kind === "members" ? "Dee" : "Docs";
      const first = kind === "members" ? ADA : BUG;
      const writes = () =>
        kind === "members"
          ? view.result.current.assigneeWrites
          : view.result.current.taskLabelWrites;
      const shown = () => (kind === "members" ? assigned(view, T1) : labelled(view, T1));
      const listed = () =>
        (kind === "members"
          ? view.result.current.members.members
          : view.result.current.labels.labels
        ).map((row) => row.id);
      // The create commits, but its answer never comes.
      vi.useFakeTimers({ shouldAdvanceTime: true });
      once(isWrite(table, "insert"), () => {
        const row = server.calls.at(-1)?.values as Record<string, string>;
        server.db[table].push({ ...row, created_at: "2026-12-09T00:00:00Z" });
        return new Promise<Result>(() => undefined);
      });
      act(() => {
        writes().createAndAttach(T1, name);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS);
      });
      await waitFor(() => {
        expect(lastToast(view)?.action).toBeDefined();
      });
      vi.useRealTimers();
      await settled();
      const oldRetry = lastToast(view)?.action?.onAction;
      const made = server.db[table].find((row) => row.name === name)?.id ?? "";
      // The refetch lists the row; the user assigns it, then takes it off again.
      await waitFor(() => {
        expect(listed()).toContain(made);
      });
      act(() => {
        writes().set(T1, [first, made], [first]);
      });
      await settled();
      await waitFor(() => {
        expect(shown()).toEqual([first, made].sort());
      });
      act(() => {
        writes().set(T1, [first], [first, made]);
      });
      await settled();
      server.calls.length = 0;
      act(() => {
        oldRetry?.();
      });
      await settled();
      expect(server.writes()).toEqual([]);
      const joins = kind === "members" ? server.db.task_assignees : server.db.task_labels;
      const column = kind === "members" ? "member_id" : "label_id";
      expect(joins.filter((r) => r.task_id === T1).map((r) => r[column])).toEqual([first]);
      expect(shown()).toEqual([first]);
    });
  }

  it("the create Retry does nothing for a task waiting to be deleted", async () => {
    const view = await mount();
    once(isWrite("team_members", "insert"), () => failure(503));
    act(() => {
      view.result.current.assigneeWrites.createAndAttach(T1, "Dee");
    });
    await settled();
    pendingDeletes(client).set(T1, { phase: "sending" });
    server.calls.length = 0;
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    expect(server.writes()).toEqual([]);
    pendingDeletes(client).remove(T1);
  });
});

describe("guards checked before any refetch", () => {
  /** Holds every later read of `table`, so a wrong rollback stays on screen to be seen. */
  function holdReadsOf(table: string, failWrite: (call: Call) => boolean) {
    server.state.intercept = (call) => {
      if (failWrite(call)) return failure(503);
      if (call.table === table && call.op === "select" && call.filters.length === 0) {
        return new Promise<Result>(() => undefined);
      }
      return undefined;
    };
  }

  it("an old toast's Retry sends nothing for an id a later change has touched", async () => {
    const view = await mount();
    once(isWrite("task_assignees", "upsert"), () => failure(503));
    act(() => {
      view.result.current.assigneeWrites.set(T1, [ADA, BO], [ADA]);
    });
    await settled();
    const oldRetry = lastToast(view)?.action?.onAction;
    // The user adds Bo again from the picker, and this time it saves.
    act(() => {
      view.result.current.assigneeWrites.set(T1, [ADA, BO], [ADA]);
    });
    await settled();
    server.calls.length = 0;
    act(() => {
      oldRetry?.();
    });
    await settled();
    expect(server.writes()).toEqual([]);
    expect(assigned(view, T1)).toEqual([ADA, BO].sort());
  });
  it("a stale join failure does not roll back an id a newer change took over", async () => {
    const view = await mount();
    const first = deferred<Result>();
    let upserts = 0;
    server.state.intercept = (call) => {
      if (call.table !== "task_assignees") return undefined;
      if (call.op === "upsert" && upserts++ === 0) return first.promise;
      return new Promise<Result>(() => undefined);
    };
    act(() => {
      view.result.current.assigneeWrites.set(T1, [ADA, BO], [ADA]);
    });
    await waitFor(() => {
      expect(assigned(view, T1)).toEqual([ADA, BO].sort());
    });
    act(() => {
      view.result.current.assigneeWrites.set(T1, [CY], [ADA, BO]);
    });
    await waitFor(() => {
      expect(assigned(view, T1)).toEqual([CY]);
    });
    first.resolve(failure(503));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(assigned(view, T1)).toEqual([CY]);
  });
  it("a failure never rolls back an id a later change still holds", async () => {
    const view = await mount();
    const first = deferred<Result>();
    let upserts = 0;
    server.state.intercept = (call) => {
      if (call.table !== "task_assignees") return undefined;
      if (call.op === "upsert" && upserts++ === 0) return first.promise;
      return new Promise<Result>(() => undefined);
    };
    // Two taps adding Bo from one rendered selection: the second is the later change to Bo.
    act(() => {
      view.result.current.assigneeWrites.set(T1, [ADA, BO], [ADA]);
      view.result.current.assigneeWrites.set(T1, [ADA, BO], [ADA]);
    });
    await waitFor(() => {
      expect(assigned(view, T1)).toEqual([ADA, BO].sort());
    });
    first.resolve(failure(503));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(assigned(view, T1)).toEqual([ADA, BO].sort());
  });

  it("Retry never adds a member removed in this tab since the failure", async () => {
    const view = await mount();
    once(isWrite("task_assignees", "upsert"), () => failure(503));
    act(() => {
      view.result.current.assigneeWrites.set(T1, [ADA, BO], [ADA]);
    });
    await settled();
    const retry = lastToast(view)?.action?.onAction;
    act(() => {
      view.result.current.memberWrites.remove(BO);
    });
    await settled();
    server.calls.length = 0;
    act(() => {
      retry?.();
    });
    await settled();
    expect(server.writes()).toEqual([]);
  });

  it("a failed remove restores assignments only on tasks that still exist", async () => {
    const view = await mount();
    client.setQueryData(queryKeys.tasks(), [{ id: T1 }]);
    holdReadsOf("task_assignees", isWrite("team_members", "delete"));
    act(() => {
      view.result.current.memberWrites.remove(ADA);
    });
    await waitFor(() => {
      expect(lastToast(view)?.message).toBe("Could not remove the person. Retry in a moment.");
    });
    expect(assigned(view, T1)).toEqual([ADA]);
    expect(assigned(view, T2)).toEqual([BO]);
  });

  it("a create that failed takes its row back out at once", async () => {
    const view = await mount();
    holdReadsOf("team_members", isWrite("team_members", "insert"));
    act(() => {
      view.result.current.assigneeWrites.createAndAttach(T1, "Dee");
    });
    await waitFor(() => {
      expect(lastToast(view)?.message).toBe("Could not add the person. Retry in a moment.");
    });
    expect(names(view)).toEqual(["Ada", "Bo", "Cy"]);
    expect(assigned(view, T1)).toEqual([ADA]);
  });
});

describe("sameName", () => {
  it("lowercases without the browser's locale", async () => {
    const { sameName } = await import("../../src/lib/names");
    const locale = vi.spyOn(String.prototype, "toLocaleLowerCase");
    expect(sameName(" INFO ", "info")).toBe(true);
    expect(locale).not.toHaveBeenCalled();
    locale.mockRestore();
  });
});

describe("acceptance: changes are deltas of what the picker showed", () => {
  interface Family {
    name: string;
    joinTable: "task_assignees" | "task_labels";
    listTable: "team_members" | "labels";
    column: "member_id" | "label_id";
    listKey: readonly unknown[];
    joinKey: readonly unknown[];
    writes: (view: View) => {
      set: (taskId: string, next: readonly string[], shown: readonly string[]) => void;
      createAndAttach: (taskId: string, name: string) => boolean;
    };
    shownOn: (view: View, taskId: string) => string[];
    /** On T1 in the seed. */
    a: string;
    b: string;
    /** Known, on no task. */
    c: string;
    /** Exists only where a test puts it. */
    d: string;
    newName: string;
  }

  const FAMILIES: Family[] = [
    {
      name: "assignees",
      joinTable: "task_assignees",
      listTable: "team_members",
      column: "member_id",
      listKey: queryKeys.members(),
      joinKey: queryKeys.taskAssignees(),
      writes: (view) => view.result.current.assigneeWrites,
      shownOn: assigned,
      a: ADA,
      b: BO,
      c: CY,
      d: uuid(14),
      newName: "Dee",
    },
    {
      name: "labels",
      joinTable: "task_labels",
      listTable: "labels",
      column: "label_id",
      listKey: queryKeys.labels(),
      joinKey: queryKeys.taskLabels(),
      writes: (view) => view.result.current.taskLabelWrites,
      shownOn: labelled,
      a: BUG,
      b: UI,
      c: uuid(24),
      d: uuid(23),
      newName: "Docs",
    },
  ];

  for (const f of FAMILIES) {
    describe(f.name, () => {
      const onT1 = () =>
        server.db[f.joinTable]
          .filter((r) => r.task_id === T1)
          .map((r) => r[f.column])
          .sort();
      const deletes = () => server.writes().filter((c) => c.op === "delete");
      const sorted = (...ids: string[]) => [...ids].sort();

      /** A row on the server only, as another tab made it. */
      function serverRow(id: string, name = `Other ${id.slice(-2)}`) {
        server.db[f.listTable].push({
          id,
          name,
          color: "gray",
          created_at: "2026-12-09T00:00:00Z",
        });
      }
      function serverJoin(id: string) {
        server.db[f.joinTable].push({ task_id: T1, [f.column]: id, user_id: "guest-1" });
      }
      /** Holds every later load of the list, so this tab's list stays as it is. */
      function holdListReloads() {
        server.state.intercept = (call) =>
          call.table === f.listTable && call.op === "select"
            ? new Promise<Result>(() => undefined)
            : undefined;
      }
      async function mountWithC() {
        serverRow(f.c);
        return mount();
      }

      it("PA: a new id this tab does not know is not added, and nothing is sent", async () => {
        const view = await mountWithC();
        act(() => {
          client.setQueryData(f.listKey, []);
        });
        act(() => {
          f.writes(view).set(T1, [f.a, f.b], [f.a]);
        });
        await new Promise((resolve) => setTimeout(resolve, 20));
        await settled();
        expect(server.writes()).toEqual([]);
        expect(onT1()).toEqual([f.a]);
      });

      it("PB: a row another tab added and this picker showed is kept", async () => {
        const view = await mountWithC();
        serverRow(f.d);
        serverJoin(f.d);
        holdListReloads();
        act(() => {
          f.writes(view).set(T1, [f.a, f.d, f.b], [f.a, f.d]);
        });
        await waitFor(() => {
          expect(server.writes()).toHaveLength(1);
        });
        expect(deletes()).toEqual([]);
        expect(onT1()).toEqual(sorted(f.a, f.b, f.d));
      });

      it("PD: a row another tab removed is not added back by a change that did not touch it", async () => {
        const view = await mountWithC();
        server.db[f.joinTable] = server.db[f.joinTable].filter((r) => r.task_id !== T1);
        act(() => {
          f.writes(view).set(T1, [f.a, f.b], [f.a]);
        });
        await settled();
        expect(onT1()).toEqual([f.b]);
        expect(f.shownOn(view, T1)).toEqual([f.b]);
      });

      it("PE: a row another tab added, not shown here, is kept", async () => {
        const view = await mountWithC();
        serverJoin(f.c);
        act(() => {
          f.writes(view).set(T1, [f.a, f.b], [f.a]);
        });
        await settled();
        expect(deletes()).toEqual([]);
        expect(onT1()).toEqual(sorted(f.a, f.b, f.c));
      });

      it("PF: a row in neither cache that the caller lists is kept", async () => {
        const view = await mountWithC();
        serverRow(f.d);
        serverJoin(f.d);
        holdListReloads();
        act(() => {
          f.writes(view).set(T1, [f.a, f.d, f.b], [f.a]);
        });
        await waitFor(() => {
          expect(server.writes()).toHaveLength(1);
        });
        expect(deletes()).toEqual([]);
        expect(onT1()).toEqual(sorted(f.a, f.b, f.d));
      });

      it("S1: an add then a remove in the same tick are both sent, ending as before", async () => {
        const view = await mountWithC();
        act(() => {
          f.writes(view).set(T1, [f.a, f.b], [f.a]);
          f.writes(view).set(T1, [f.a], [f.a, f.b]);
        });
        await settled();
        expect(server.writes().map((c) => c.op)).toEqual(["upsert", "delete"]);
        expect(onT1()).toEqual([f.a]);
        expect(f.shownOn(view, T1)).toEqual([f.a]);
      });

      it("S2: create-and-attach then a change from the older selection keeps both", async () => {
        const view = await mountWithC();
        act(() => {
          f.writes(view).createAndAttach(T1, f.newName);
          f.writes(view).set(T1, [f.a, f.b], [f.a]);
        });
        await settled();
        const made = server.db[f.listTable].find((r) => r.name === f.newName)?.id ?? "";
        expect(deletes()).toEqual([]);
        expect(onT1()).toEqual(sorted(f.a, f.b, made));
      });

      it("S3: a second pick from a selection one render behind keeps the first pick", async () => {
        const view = await mountWithC();
        act(() => {
          f.writes(view).set(T1, [f.a, f.b], [f.a]);
        });
        await waitFor(() => {
          expect(f.shownOn(view, T1)).toEqual(sorted(f.a, f.b));
        });
        act(() => {
          f.writes(view).set(T1, [f.a, f.c], [f.a]);
        });
        await settled();
        expect(deletes()).toEqual([]);
        expect(onT1()).toEqual(sorted(f.a, f.b, f.c));
      });

      it("S4: Retry resends the same add only, keeping a row another tab added since", async () => {
        const view = await mountWithC();
        once(isWrite(f.joinTable, "upsert"), () => failure(503));
        act(() => {
          f.writes(view).set(T1, [f.a, f.b], [f.a]);
        });
        await settled();
        serverJoin(f.c);
        // The other tab's row reaches this tab before Retry.
        await act(async () => {
          await client.invalidateQueries({ queryKey: f.joinKey });
        });
        await waitFor(() => {
          expect(f.shownOn(view, T1)).toEqual(sorted(f.a, f.c));
        });
        server.calls.length = 0;
        act(() => {
          lastToast(view)?.action?.onAction();
        });
        await settled();
        expect(server.writes()).toHaveLength(1);
        expect(server.writes()[0]).toMatchObject({
          op: "upsert",
          values: [{ task_id: T1, [f.column]: f.b }],
        });
        expect(onT1()).toEqual(sorted(f.a, f.b, f.c));
      });

      it("a row this picker showed and the user took off is deleted", async () => {
        const view = await mountWithC();
        act(() => {
          f.writes(view).set(T1, [f.b], [f.a]);
        });
        await settled();
        expect(deletes()).toHaveLength(1);
        expect(onT1()).toEqual([f.b]);
      });
    });
  }

  it("a member removed in this tab is never added by a change", async () => {
    const view = await mount();
    act(() => {
      view.result.current.memberWrites.remove(ADA);
    });
    await settled();
    server.calls.length = 0;
    act(() => {
      view.result.current.assigneeWrites.set(T2, [ADA, BO, CY], [BO]);
    });
    await settled();
    expect(server.writes().map((c) => c.op)).toEqual(["upsert"]);
    expect(server.writes()[0]?.values).toEqual([{ task_id: T2, member_id: CY }]);
  });
});

describe("Retries wait for the lists", () => {
  /** Empties the members list and holds its reload, as after it was dropped from the cache. */
  function unloadMembers() {
    server.state.intercept = (call) =>
      call.table === "team_members" && call.op === "select"
        ? new Promise<Result>(() => undefined)
        : undefined;
    act(() => {
      client.removeQueries({ queryKey: queryKeys.members() });
    });
  }

  it("the set Retry sends nothing while the join table is not loaded", async () => {
    const view = await mount();
    once(isWrite("task_assignees", "upsert"), () => failure(503));
    act(() => {
      pickAssignees(view, T1, [ADA, BO]);
    });
    await settled();
    // Without the join table, every id would look new to the task and Ada's row could go.
    server.state.intercept = (call) =>
      call.table === "task_assignees" && call.op === "select" && call.filters.length === 0
        ? new Promise<Result>(() => undefined)
        : undefined;
    act(() => {
      client.removeQueries({ queryKey: queryKeys.taskAssignees() });
      client.setQueryData(queryKeys.members(), []);
    });
    server.calls.length = 0;
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(server.writes()).toEqual([]);
    expect(server.db.task_assignees.filter((r) => r.task_id === T1)).toHaveLength(1);
  });

  it("the create Retry sends nothing while the list is not loaded", async () => {
    const view = await mount();
    once(isWrite("team_members", "insert"), () => failure(503));
    act(() => {
      view.result.current.assigneeWrites.createAndAttach(T1, "Dee");
    });
    await settled();
    unloadMembers();
    server.calls.length = 0;
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(server.writes()).toEqual([]);
  });
});

describe("failures from a task's drawer", () => {
  it("a failed assignment is said in the drawer too, and one Retry clears both", async () => {
    const view = await mount();
    once(isWrite("task_assignees", "upsert"), () => failure(503));
    act(() => {
      pickAssignees(view, T1, [ADA, BO]);
    });
    await settled();
    const message = "Could not save all of the assignee changes. Retry in a moment.";
    expect(lastToast(view)?.message).toBe(message);
    expect(view.result.current.drawerT1?.message).toBe(message);

    act(() => {
      view.result.current.drawerT1?.onRetry?.();
    });
    await settled();
    expect(assigned(view, T1)).toEqual([ADA, BO].sort());
    expect(view.result.current.drawerT1).toBeNull();
    expect(toastText(view)).not.toContain(message);
  });

  it("a new change to the same ids closes the old failure", async () => {
    const view = await mount();
    once(isWrite("task_labels", "upsert"), () => failure(503));
    act(() => {
      pickLabels(view, T1, [BUG, UI]);
    });
    await settled();
    expect(view.result.current.drawerT1).not.toBeNull();
    act(() => {
      pickLabels(view, T1, [BUG, UI]);
    });
    await settled();
    expect(view.result.current.drawerT1).toBeNull();
    expect(labelled(view, T1)).toEqual([BUG, UI].sort());
  });

  it("a change to other ids keeps the earlier failure and its Retry", async () => {
    const view = await mount();
    once(isWrite("task_assignees", "upsert"), () => failure(503));
    act(() => {
      pickAssignees(view, T1, [ADA, BO]);
    });
    await settled();
    act(() => {
      pickAssignees(view, T1, [ADA, CY]);
    });
    await settled();
    expect(assigned(view, T1)).toEqual([ADA, CY].sort());
    // Bo's Retry is still offered in the drawer, and it adds Bo.
    act(() => {
      view.result.current.drawerT1?.onRetry?.();
    });
    await settled();
    expect(assigned(view, T1)).toEqual([ADA, BO, CY].sort());
  });

  it("a drawer label rename whose Retry fails again is still said in the drawer", async () => {
    const view = await mount();
    once(isWrite("labels", "update"), () => failure(503));
    act(() => {
      view.result.current.labelWrites.rename(BUG, "Defect", T1);
    });
    await settled();
    once(isWrite("labels", "update"), () => failure(503));
    act(() => {
      view.result.current.drawerT1?.onRetry?.();
    });
    await settled();
    expect(view.result.current.drawerT1?.message).toBe(
      "Could not rename the label. Retry in a moment.",
    );
  });

  it("a name taken on the server ends in the drawer with no Retry, nothing created or attached", async () => {
    const view = await mount();
    server.db.labels.push({
      id: uuid(29),
      name: "Docs",
      color: "gray",
      created_at: "2026-12-05T00:00:00Z",
    });
    act(() => {
      view.result.current.taskLabelWrites.createAndAttach(T1, "docs");
    });
    await settled();
    const message = "A label with that name already exists.";
    expect(lastToast(view)?.message).toBe(message);
    expect(lastToast(view)?.action).toBeUndefined();
    expect(view.result.current.drawerT1).toEqual({ message });
    expect(labelled(view, T1)).toEqual([BUG]);
    expect(server.db.labels.filter((l) => String(l.name).toLowerCase() === "docs")).toHaveLength(1);
    expect(server.db.task_labels.filter((r) => r.task_id === T1)).toHaveLength(1);
  });

  it("a label rename made from the drawer that fails is said there, and Retry saves it", async () => {
    const view = await mount();
    once(isWrite("labels", "update"), () => failure(503));
    act(() => {
      view.result.current.labelWrites.rename(BUG, "Defect", T1);
    });
    await settled();
    expect(view.result.current.drawerT1?.message).toBe(
      "Could not rename the label. Retry in a moment.",
    );
    act(() => {
      view.result.current.drawerT1?.onRetry?.();
    });
    await settled();
    expect(labelNames(view)).toContain("Defect");
    expect(view.result.current.drawerT1).toBeNull();
  });

  it("a member write from the sidebar stays a toast only", async () => {
    const view = await mount();
    once(isWrite("team_members", "update"), () => failure(503));
    act(() => {
      view.result.current.memberWrites.rename(ADA, "Ada L");
    });
    await settled();
    expect(lastToast(view)?.action?.label).toBe("Retry");
    expect(view.result.current.drawerT1).toBeNull();
  });
});

describe("a member or label gone during a change", () => {
  it("offers Retry for the ids still there, and Retry sends only those", async () => {
    const view = await mount();
    server.db.team_members = server.db.team_members.filter((m) => m.id !== CY);
    act(() => {
      pickAssignees(view, T1, [ADA, BO, CY]);
    });
    await settled();
    expect(lastToast(view)?.message).toBe(
      "A person in this change no longer exists, so it was not fully saved.",
    );
    expect(lastToast(view)?.action?.label).toBe("Retry");
    expect(names(view)).toEqual(["Ada", "Bo"]);

    server.calls.length = 0;
    act(() => {
      lastToast(view)?.action?.onAction();
    });
    await settled();
    const upserts = server.calls.filter(isWrite("task_assignees", "upsert"));
    expect(upserts).toHaveLength(1);
    expect(JSON.stringify(upserts[0])).toContain(BO);
    expect(JSON.stringify(upserts[0])).not.toContain(CY);
    expect(assigned(view, T1)).toEqual([ADA, BO].sort());
  });

  it("a gone task stays final, with no Retry", async () => {
    const view = await mount();
    server.db.tasks = server.db.tasks.filter((t) => t.id !== T1);
    act(() => {
      pickAssignees(view, T1, [ADA, BO]);
    });
    await settled();
    expect(lastToast(view)?.message).toBe("This task no longer exists.");
    expect(lastToast(view)?.action).toBeUndefined();
  });

  it("does not hold later writes while it reads the list again (W1)", async () => {
    const view = await mount();
    server.db.team_members = server.db.team_members.filter((m) => m.id !== CY);
    const held = deferred<Result>();
    let holding = false;
    server.state.intercept = (call) => {
      if (holding && call.table === "team_members" && call.op === "select") return held.promise;
      return undefined;
    };
    holding = true;
    act(() => {
      view.result.current.assigneeWrites.set(T1, [ADA, CY], [ADA]);
    });
    await waitFor(() => {
      expect(server.calls.some(isWrite("task_assignees", "upsert"))).toBe(true);
    });
    act(() => {
      view.result.current.labelWrites.recolor(BUG, "green");
    });
    // The recolor goes out while the members read is still held.
    await waitFor(() => {
      expect(server.calls.some(isWrite("labels", "update"))).toBe(true);
    });
    expect(view.result.current.saveT1).not.toBe("saving");

    holding = false;
    held.resolve({ data: server.db.team_members, error: null, status: 200 });
    await settled();
    expect(lastToast(view)?.message).toBe(
      "A person in this change no longer exists, so it was not fully saved.",
    );
  });

  it("still says it, with Retry, when the list cannot be read again", async () => {
    const view = await mount();
    server.db.team_members = server.db.team_members.filter((m) => m.id !== CY);
    let refusing = false;
    server.state.intercept = (call) =>
      refusing && call.table === "team_members" && call.op === "select" ? failure(503) : undefined;
    refusing = true;
    act(() => {
      view.result.current.assigneeWrites.set(T1, [ADA, CY], [ADA]);
    });
    await waitFor(
      () => {
        expect(lastToast(view)?.action?.label).toBe("Retry");
      },
      { timeout: 4000 },
    );
    refusing = false;
  });

  /** Sets up W1's failure with the members read held, and returns its release. */
  async function heldGoneMember() {
    const view = await mount();
    server.db.team_members = server.db.team_members.filter((m) => m.id !== CY);
    const held = deferred<Result>();
    let holding = true;
    server.state.intercept = (call) =>
      holding && call.table === "team_members" && call.op === "select" ? held.promise : undefined;
    act(() => {
      view.result.current.assigneeWrites.set(T1, [ADA, CY], [ADA]);
    });
    await waitFor(() => {
      expect(server.calls.some(isWrite("task_assignees", "upsert"))).toBe(true);
    });
    await waitFor(() => {
      expect(client.isMutating()).toBe(0);
    });
    const release = async () => {
      holding = false;
      held.resolve({ data: server.db.team_members, error: null, status: 200 });
      await settled();
    };
    return { view, release };
  }

  it("says nothing for a task marked for deletion while the list was read (N-e)", async () => {
    const { view, release } = await heldGoneMember();
    const before = toastText(view).length;
    pendingDeletes(client).set(T1, { phase: "sending" });
    await release();
    expect(toastText(view)).toHaveLength(before);
    expect(view.result.current.drawerT1).toBeNull();
    pendingDeletes(client).remove(T1);
  });

  it("says nothing for a task deleted while the list was read (N-b)", async () => {
    const { view, release } = await heldGoneMember();
    const before = toastText(view).length;
    client.setQueryData(queryKeys.tasks(), [{ id: T2 }]);
    await release();
    expect(toastText(view)).toHaveLength(before);
  });

  it("offers Retry once the deadline passes on a read that never answers (N-c)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { view } = await heldGoneMember();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS);
      });
      await waitFor(() => {
        expect(lastToast(view)?.action?.label).toBe("Retry");
      });
      expect(lastToast(view)?.message).toBe(
        "A person in this change no longer exists, so it was not fully saved.",
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
