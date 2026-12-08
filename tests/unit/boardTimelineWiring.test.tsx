import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissAllToasts } from "../../src/components/toast/toastStore";
import type { Task } from "../../src/features/board/data/types";
import { createQueryClient } from "../../src/lib/queryClient";
import { failedDrafts } from "../../src/features/task/data/failedDrafts";
import { createFakeServer, deferred, failure, RAW, type Call } from "./helpers/fakeServer";
import { makeTask } from "./helpers/tasks";

const server = createFakeServer();
vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: server.client } }));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T1 = uuid(1);
const T2 = uuid(2);

const state = vi.hoisted(() => ({ tasks: [] as Task[] }));

vi.mock("../../src/features/board/data/useTasks", () => ({
  useTasks: () => ({ tasks: state.tasks, isPending: false, error: null, reload: vi.fn() }),
}));

const { BoardPage } = await import("../../src/features/board/BoardPage");

let client: QueryClient;

function seed() {
  state.tasks = [
    makeTask({ id: T1, number: 1, title: "Write the brief", position: 1000 }),
    makeTask({ id: T2, number: 2, title: "Book the room", position: 2000 }),
  ];
  server.db.tasks.push({ id: T1 }, { id: T2 });
  const at = "2026-12-01T00:00:00Z";
  server.db.subtasks.push(
    { id: uuid(31), task_id: T1, title: "Outline", is_done: true, position: 1000, created_at: at },
    { id: uuid(32), task_id: T1, title: "Record", is_done: false, position: 2000, created_at: at },
  );
}

function renderPage(path = "/") {
  const router = createMemoryRouter([{ path: "/", Component: BoardPage }], {
    initialEntries: [path],
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** Opens another task's drawer, as a card or the command menu does. */
async function openOther(router: ReturnType<typeof renderPage>, id: string) {
  await act(async () => {
    await router.navigate(`/?task=${id}`);
  });
}

const forTask = (call: Call, id: string) =>
  call.filters.some((filter) => filter.column === "task_id" && filter.value === id);

/** Seeds one comment and one history row on a task. */
function seedTimeline(id: string, body: string, title: string) {
  const at = "2026-12-02T00:00:00Z";
  server.db.comments.push({
    id: crypto.randomUUID(),
    task_id: id,
    body,
    user_id: "guest-1",
    created_at: at,
  });
  server.db.task_activity.push({
    id: server.db.task_activity.length + 1,
    task_id: id,
    kind: "subtask_added",
    detail: { title },
    user_id: "guest-1",
    created_at: at,
  });
}

const comments = () => within(screen.getByRole("dialog")).queryByRole("list", { name: "Comments" });
const failedBlock = () => screen.queryByText("This comment was not sent.");

const card = (id: string) => document.querySelector<HTMLElement>(`[data-task-id="${id}"]`);
const reads = (table: string) =>
  server.calls.filter((call) => call.table === table && call.op === "select");

beforeEach(() => {
  server.reset();
  client = createQueryClient();
  seed();
});

afterEach(() => {
  expect(document.body).not.toHaveTextContent(RAW);
  act(() => {
    dismissAllToasts();
  });
  cleanup();
  client.clear();
});

describe("the cards' subtask counts", () => {
  it("come from one read for the whole board, and only on tasks that have subtasks", async () => {
    renderPage();
    await waitFor(() => {
      expect(card(T1)).toHaveTextContent("1 of 2 subtasks done");
    });
    expect(card(T2)).not.toHaveTextContent(/subtasks done/);
    expect(reads("subtasks")).toHaveLength(1);
  });

  it("follow a check made in the drawer", async () => {
    renderPage(`/?task=${T1}`);
    const record = await screen.findByRole("checkbox", { name: "Record" });
    fireEvent.click(record);
    await waitFor(() => {
      expect(card(T1)).toHaveTextContent("2 of 2 subtasks done");
    });
  });

  it("are not shown when the read fails, which the drawer says once", async () => {
    let failing = true;
    server.state.intercept = (call) =>
      failing && call.table === "subtasks" && call.op === "select" ? failure(500) : undefined;
    renderPage(`/?task=${T1}`);
    const drawer = await screen.findByRole("dialog");
    await waitFor(
      () => {
        expect(within(drawer).getByText(/Could not load the subtasks/)).toBeInTheDocument();
      },
      { timeout: 4000 },
    );
    expect(screen.getAllByText(/Could not load the subtasks/)).toHaveLength(1);
    for (const id of [T1, T2]) expect(card(id)).not.toHaveTextContent(/\d\/\d|subtasks done/);
    expect(within(drawer).getByRole("textbox", { name: "New subtask" })).toBeDisabled();

    failing = false;
    const alert = within(drawer)
      .getAllByRole("alert")
      .find((node) => node.textContent.includes("subtasks"));
    fireEvent.click(within(alert as HTMLElement).getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(card(T1)).toHaveTextContent("1 of 2 subtasks done");
    });
    expect(screen.queryByText(/Could not load the subtasks/)).toBeNull();
  });
});

describe("the drawer's comments and history", () => {
  it("are read only once a task is open, and only that task's", async () => {
    renderPage();
    await waitFor(() => {
      expect(card(T1)).toHaveTextContent("subtasks done");
    });
    expect(reads("comments")).toEqual([]);
    expect(reads("task_activity")).toEqual([]);

    const title = card(T1)?.querySelector<HTMLElement>("[data-open]") as HTMLElement;
    fireEvent.click(title);
    await screen.findByText("No comments yet.");
    for (const table of ["comments", "task_activity"]) {
      expect(reads(table).map((call) => call.filters)).toEqual([
        [{ column: "task_id", op: "eq", value: T1 }],
      ]);
    }
  });
});

describe("the drawer follows the open task", () => {
  it("shows a failed comment only on its own task", async () => {
    act(() => {
      failedDrafts(client).add({
        commentId: "c1",
        taskId: T1,
        body: "Unsent on the brief",
        toastId: null,
        retry: () => undefined,
      });
    });
    const router = renderPage(`/?task=${T2}`);
    await screen.findByText("No comments yet.");
    expect(failedBlock()).toBeNull();
    expect(screen.queryByText("Unsent on the brief")).toBeNull();

    await openOther(router, T1);
    await waitFor(() => {
      expect(failedBlock()).toBeInTheDocument();
    });
    expect(screen.getByText("Unsent on the brief")).toBeInTheDocument();
  });

  it("shows the second task's comments and history, and sends to it, when the first task's reads answer late", async () => {
    seedTimeline(T1, "About the brief", "Brief outline");
    seedTimeline(T2, "About the room", "Room booking");
    const late = deferred<undefined>();
    server.state.intercept = (call) =>
      call.op === "select" &&
      (call.table === "comments" || call.table === "task_activity") &&
      forTask(call, T1)
        ? late.promise.then(() => server.commit(call))
        : undefined;

    const router = renderPage(`/?task=${T1}`);
    await screen.findByText("Loading comments…");
    await openOther(router, T2);
    await screen.findByText("About the room");
    await act(async () => {
      late.resolve(undefined);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const drawer = screen.getByRole("dialog");
    expect(within(drawer).getByText("About the room")).toBeInTheDocument();
    expect(within(drawer).getByText("Added the subtask “Room booking”")).toBeInTheDocument();
    expect(within(drawer).queryByText("About the brief")).toBeNull();
    expect(within(drawer).queryByText(/Brief outline/)).toBeNull();

    const field = within(drawer).getByRole("textbox", { name: "Comment" });
    fireEvent.change(field, { target: { value: "Booked" } });
    fireEvent.keyDown(field, { key: "Enter", ctrlKey: true });
    await waitFor(() => {
      expect(server.db.comments.filter((row) => row.body === "Booked")).toHaveLength(1);
    });
    expect(server.db.comments.find((row) => row.body === "Booked")?.task_id).toBe(T2);
    expect(comments()).toHaveTextContent("Booked");
  });

  it("lets nothing be typed into the composer until the comments have loaded", async () => {
    const held = deferred<undefined>();
    server.state.intercept = (call) =>
      call.op === "select" && call.table === "comments"
        ? held.promise.then(() => server.commit(call))
        : undefined;
    renderPage(`/?task=${T1}`);
    await screen.findByText("Loading comments…");
    const field = screen.getByRole("textbox", { name: "Comment" });
    expect(field).toBeDisabled();
    await act(async () => {
      held.resolve(undefined);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await waitFor(() => {
      expect(field).toBeEnabled();
    });
  });
});
