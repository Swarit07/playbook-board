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
import { createFakeServer, failure, type Call } from "./helpers/fakeServer";

const server = createFakeServer();
vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: server.client } }));

/** Every failure said through the one failure path, in order. */
const reported = vi.hoisted(() => [] as { message: string; spot?: unknown }[]);
vi.mock("../../src/features/board/data/saveFailures", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/features/board/data/saveFailures")>();
  return {
    ...real,
    reportSaveFailure: (...args: Parameters<typeof real.reportSaveFailure>) => {
      reported.push(args[1]);
      return real.reportSaveFailure(...args);
    },
  };
});

const { useTasks } = await import("../../src/features/board/data/useTasks");
const { useMoveTask } = await import("../../src/features/board/data/useMoveTask");
const { useCreateTask } = await import("../../src/features/board/data/useCreateTask");
const { useDeleteTask } = await import("../../src/features/board/data/useDeleteTask");
const { useUpdateTask } = await import("../../src/features/board/data/useUpdateTask");
const { useLoadSampleBoard } = await import("../../src/features/board/data/useLoadSampleBoard");
const { useSaveError } = await import("../../src/features/board/data/saveFailures");
const { useMembers, useMemberWrites } = await import("../../src/features/team/data/useMembers");
const { useTaskComments } = await import("../../src/features/task/data/useComments");
const { useCommentWrites } = await import("../../src/features/task/data/useCommentWrites");

const TASK = "00000000-0000-4000-8000-0000000000a1";
const MEMBER = "00000000-0000-4000-8000-0000000000b1";

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function useEverything() {
  return {
    tasks: useTasks(),
    move: useMoveTask(),
    create: useCreateTask(),
    remove: useDeleteTask(),
    update: useUpdateTask(),
    sample: useLoadSampleBoard(),
    members: useMembers(),
    memberWrites: useMemberWrites(),
    comments: useTaskComments(TASK),
    commentWrites: useCommentWrites(),
    toasts: useToasts(),
    saveError: useSaveError(TASK),
  };
}

async function render(board: "full" | "empty" = "full") {
  if (board === "full") {
    server.db.tasks.push({
      id: TASK,
      title: "Plan",
      status: "todo",
      priority: "normal",
      position: 1000,
    } as never);
  }
  server.db.team_members.push({ id: MEMBER, name: "Ada", color: "blue" });
  const view = renderHook(useEverything, { wrapper });
  await waitFor(() => {
    expect(view.result.current.tasks.isPending).toBe(false);
    expect(view.result.current.members.members).toHaveLength(1);
    expect(view.result.current.comments.isPending).toBe(false);
  });
  return view;
}

/** Fails every request `match` picks; the database answers the rest. */
function failEvery(match: (call: Call) => boolean) {
  server.state.intercept = (call) => (match(call) ? failure(500) : undefined);
}

const writesTo = (table: string, op: Call["op"]) => () =>
  server.calls.filter((call) => call.table === table && call.op === op).length;

const retryToast = (toasts: readonly Toast[]) =>
  toasts.find((toast) => toast.tone === "error" && toast.action?.label === "Retry");

/**
 * Waits for the failure's toast, presses its Retry twice in one go, as a double click or the
 * toast and the drawer together would, and returns how many more requests went out.
 */
async function pressRetryTwice(
  view: Awaited<ReturnType<typeof render>>,
  sent: () => number,
): Promise<number> {
  await waitFor(() => {
    expect(retryToast(view.result.current.toasts)).toBeDefined();
  });
  const before = sent();
  const retry = retryToast(view.result.current.toasts)?.action?.onAction;
  act(() => {
    retry?.();
    retry?.();
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  return sent() - before;
}

beforeEach(() => {
  client = createQueryClient();
  reported.length = 0;
});

afterEach(() => {
  act(() => {
    dismissAllToasts();
  });
  client.clear();
  server.reset();
});

describe("every write reports a failure through the one path, with a Retry that runs once", () => {
  it("a move", async () => {
    const view = await render();
    failEvery((call) => call.table === "tasks" && call.op === "update");

    act(() => {
      view.result.current.move({ id: TASK, status: "done", position: 2000 });
    });

    expect(await pressRetryTwice(view, writesTo("tasks", "update"))).toBe(1);
    expect(reported[0]).toEqual({
      message: "Could not save the move. Retry in a moment.",
      retry: expect.any(Function) as unknown,
    });
  });

  it("a create", async () => {
    const view = await render();
    failEvery((call) => call.table === "tasks" && call.op === "insert");

    act(() => {
      view.result.current.create({ status: "todo" });
    });

    expect(await pressRetryTwice(view, writesTo("tasks", "insert"))).toBe(1);
    expect(reported[0]?.message).toBe("Could not create the task. Retry in a moment.");
    expect(reported[0]?.spot).toBeUndefined();
  });

  it("a delete", async () => {
    const view = await render();
    failEvery((call) => call.table === "tasks" && call.op === "delete");

    act(() => {
      view.result.current.remove(TASK, () => undefined);
    });
    // The delete is sent once its Undo toast goes.
    const undo = view.result.current.toasts.find((toast) => toast.action?.label === "Undo");
    act(() => {
      if (undo) dismissToast(undo.id);
    });

    expect(await pressRetryTwice(view, writesTo("tasks", "delete"))).toBe(1);
    expect(reported[0]?.message).toBe("Could not delete the task. Retry in a moment.");
  });

  it("the sample board", async () => {
    const view = await render("empty");
    failEvery((call) => call.table === "tasks" && call.op === "insert");

    act(() => {
      view.result.current.sample.load();
    });

    expect(await pressRetryTwice(view, writesTo("tasks", "insert"))).toBe(1);
    expect(reported[0]?.message).toBe("Could not load the sample board. Retry in a moment.");
  });

  it("a field save whose task is gone, said in the drawer too", async () => {
    const view = await render();
    server.db.tasks.length = 0;

    act(() => {
      view.result.current.update({ id: TASK, patch: { title: "Renamed" } });
    });

    await waitFor(() => {
      expect(view.result.current.saveError).toEqual({ message: "This task no longer exists." });
    });
    expect(reported).toEqual([
      {
        message: "This task no longer exists.",
        retry: null,
        spot: { taskId: TASK, fields: ["title"] },
      },
    ]);
  });

  it("a member added on the Team page", async () => {
    const view = await render();
    failEvery((call) => call.table === "team_members" && call.op === "insert");

    act(() => {
      view.result.current.memberWrites.add({ name: "Bo", color: "green" });
    });

    expect(await pressRetryTwice(view, writesTo("team_members", "insert"))).toBe(1);
    expect(reported[0]?.message).toBe("Could not add the person. Retry in a moment.");
    expect(reported[0]?.spot).toBeUndefined();
  });

  it("a member renamed on the Team page", async () => {
    const view = await render();
    failEvery((call) => call.table === "team_members" && call.op === "update");

    act(() => {
      view.result.current.memberWrites.rename(MEMBER, "Ada Lee");
    });

    expect(await pressRetryTwice(view, writesTo("team_members", "update"))).toBe(1);
    expect(reported[0]?.message).toBe("Could not rename the person. Retry in a moment.");
    expect(reported[0]?.spot).toBeUndefined();
  });

  it("a comment, whose toast and composer share one Retry", async () => {
    const view = await render();
    failEvery((call) => call.table === "comments" && call.op === "insert");

    act(() => {
      view.result.current.commentWrites.send(TASK, "Looks good");
    });

    expect(await pressRetryTwice(view, writesTo("comments", "insert"))).toBe(1);
    expect(reported[0]?.message).toBe("Could not send the comment. Retry in a moment.");
    expect(reported[0]?.spot).toBeUndefined();
  });
});
