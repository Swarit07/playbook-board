import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "../../src/features/board/data/types";
import { createQueryClient } from "../../src/lib/queryClient";

const NEW_ID = "00000000-0000-4000-8000-0000000000aa";
const TASK: Task = {
  id: "00000000-0000-4000-8000-000000000001",
  user_id: "guest-1",
  number: 1,
  title: "Write the brief",
  description: null,
  status: "todo",
  priority: "normal",
  due_date: null,
  position: 1000,
  created_at: "2026-12-07T00:00:00Z",
  updated_at: "2026-12-07T00:00:00Z",
};

const state = vi.hoisted(() => ({
  tasks: [] as unknown[],
  create: vi.fn(),
  loadSample: vi.fn(),
}));

vi.mock("../../src/features/board/data/useTasks", () => ({
  useTasks: () => ({ tasks: state.tasks, isPending: false, error: null, reload: vi.fn() }),
}));
vi.mock("../../src/features/board/data/useCreateTask", () => ({
  useCreateTask: () => state.create,
}));
vi.mock("../../src/features/board/data/useLoadSampleBoard", () => ({
  useLoadSampleBoard: () => ({ load: state.loadSample, isLoading: false }),
}));

const { CommandHost } = await import("../../src/app/CommandHost");

function Host() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  return (
    <>
      <output aria-label="Address">{`${location.pathname}${location.search}`}</output>
      <input aria-label="Some field" />
      <CommandHost open={open} onOpenChange={setOpen} sidebar={null} />
    </>
  );
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/", Component: Host },
      { path: "/insights", Component: Host },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** Where the app is now, path and query. */
const where = () => screen.getByRole("status", { name: "Address" }).textContent;
const menu = () => screen.queryByRole("dialog");
const press = (target: Element | Document, init: KeyboardEventInit) => {
  act(() => {
    fireEvent.keyDown(target, { key: "k", ...init });
  });
};
const option = (name: string | RegExp) =>
  within(screen.getByRole("dialog")).getByRole("option", { name });

beforeEach(() => {
  state.tasks = [TASK];
  state.create.mockReset().mockReturnValue({ id: NEW_ID });
  state.loadSample.mockReset();
});

describe("CommandHost", () => {
  it("opens and closes with Ctrl + K or Cmd + K", () => {
    renderAt("/");
    press(document.body, { ctrlKey: true });
    expect(menu()).toBeInTheDocument();
    press(document.body, { metaKey: true });
    expect(menu()).not.toBeInTheDocument();
  });

  it("does not open while typing in a field", () => {
    renderAt("/");
    press(screen.getByRole("textbox", { name: "Some field" }), { ctrlKey: true });
    expect(menu()).not.toBeInTheDocument();
  });

  it("offers Load sample board only on an empty board, and Clear filters only while filtering", () => {
    state.tasks = [];
    renderAt("/?f=urgent");
    press(document.body, { ctrlKey: true });
    expect(option("Load sample board")).toBeInTheDocument();
    expect(option("Clear filters")).toBeInTheDocument();
    expect(
      within(screen.getByRole("dialog")).queryByRole("option", {
        name: "Show urgent and high tasks",
      }),
    ).toBeNull();
  });

  it("leaves out Load sample board and Clear filters when they would do nothing", () => {
    renderAt("/");
    press(document.body, { ctrlKey: true });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).queryByRole("option", { name: "Load sample board" })).toBeNull();
    expect(within(dialog).queryByRole("option", { name: "Clear filters" })).toBeNull();
  });

  it("clears the filters over an open task in that task's entry, closing it", () => {
    const router = renderAt(`/?f=urgent&q=brief&task=${TASK.id}`);
    press(document.body, { ctrlKey: true });
    fireEvent.click(option("Clear filters"));
    expect(where()).toBe("/");
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("pushes a filter when no task is open", () => {
    const router = renderAt("/");
    press(document.body, { ctrlKey: true });
    fireEvent.click(option("Show urgent and high tasks"));
    expect(where()).toBe("/?f=urgent");
    expect(router.state.historyAction).toBe("PUSH");
  });

  it("opens a task on the board from another page", () => {
    renderAt("/insights");
    press(document.body, { ctrlKey: true });
    fireEvent.click(option(/Write the brief/));
    expect(where()).toBe(`/?task=${TASK.id}`);
    expect(menu()).not.toBeInTheDocument();
  });

  it("creates a task and opens it on the board, keeping the filters", () => {
    renderAt("/?f=week");
    press(document.body, { ctrlKey: true });
    fireEvent.click(option("New task"));
    expect(state.create).toHaveBeenCalledWith({ status: "todo" });
    expect(where()).toBe(`/?f=week&task=${NEW_ID}`);
  });

  it("shows a quick answer's tasks on the board in place of the other filters", () => {
    state.tasks = [{ ...TASK, due_date: "2020-01-01" }];
    renderAt("/insights");
    press(document.body, { ctrlKey: true });
    fireEvent.click(option("What is overdue?"));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Show these tasks" }),
    );
    expect(where()).toBe(`/?t=${TASK.id}`);
  });

  it("switching tasks from a shared link does not mark the entry as opened by the app", () => {
    const OTHER = "00000000-0000-4000-8000-000000000002";
    state.tasks = [TASK, { ...TASK, id: OTHER, title: "Read the notes", number: 2 }];
    const router = renderAt(`/?task=${TASK.id}`);
    press(document.body, { ctrlKey: true });
    fireEvent.click(option(/Read the notes/));

    expect(where()).toBe(`/?task=${OTHER}`);
    expect(router.state.historyAction).toBe("REPLACE");
    const opened = (router.state.location.state as { openedTask?: string } | null)?.openedTask;
    expect(opened).toBeUndefined();
  });

  it("switching tasks keeps the mark when the app opened the first one", () => {
    const OTHER = "00000000-0000-4000-8000-000000000002";
    state.tasks = [TASK, { ...TASK, id: OTHER, title: "Read the notes", number: 2 }];
    const router = renderAt("/");
    act(() => {
      void router.navigate(`/?task=${TASK.id}`, { state: { openedTask: TASK.id } });
    });
    press(document.body, { ctrlKey: true });
    fireEvent.click(option(/Read the notes/));

    expect(router.state.historyAction).toBe("REPLACE");
    expect(router.state.location.state).toMatchObject({ openedTask: OTHER });
  });

  it("goes to Insights", () => {
    renderAt("/");
    press(document.body, { ctrlKey: true });
    fireEvent.click(option("Insights"));
    expect(where()).toBe("/insights");
  });
});
