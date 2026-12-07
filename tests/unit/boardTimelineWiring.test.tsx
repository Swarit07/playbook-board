import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissAllToasts } from "../../src/components/toast/toastStore";
import type { Task } from "../../src/features/board/data/types";
import { createQueryClient } from "../../src/lib/queryClient";
import { createFakeServer, failure, RAW } from "./helpers/fakeServer";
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
}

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
