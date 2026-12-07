import { QueryClientProvider, onlineManager, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { taskMutationKey } from "../../src/features/board/data/mutationSupport";
import type { BoardLoadError, Task } from "../../src/features/board/data/types";
import { createQueryClient } from "../../src/lib/queryClient";

const state = vi.hoisted(() => ({
  tasks: [] as Task[],
  isPending: false,
  error: null as BoardLoadError | null,
  reload: vi.fn(),
  create: vi.fn(),
  move: vi.fn(),
}));

vi.mock("../../src/features/board/data/useTasks", () => ({
  useTasks: () => ({
    tasks: state.tasks,
    isPending: state.isPending,
    error: state.error,
    reload: state.reload,
  }),
}));
vi.mock("../../src/features/board/data/useCreateTask", () => ({
  useCreateTask: () => state.create,
}));
vi.mock("../../src/features/board/data/useMoveTask", () => ({
  useMoveTask: () => state.move,
}));

const { BoardPage } = await import("../../src/features/board/BoardPage");

const NEW_ID = "00000000-0000-4000-8000-0000000000aa";

function task(overrides: Partial<Task>): Task {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    number: 1,
    title: "Write the brief",
    status: "todo",
    priority: "normal",
    position: 1000,
    description: null,
    due_date: null,
    created_at: "2026-12-07T00:00:00Z",
    updated_at: "2026-12-07T00:00:00Z",
    user_id: "guest-1",
    ...overrides,
  };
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

const board = () => screen.getByRole("region", { name: "Board" });

/** What the e2e fake answers on every failure. The page must only ever show fixed copy. */
const RAW_SERVER_TEXT = "raw server text";

let client: QueryClient;

beforeEach(() => {
  client = createQueryClient();
  state.tasks = [];
  state.isPending = false;
  state.error = null;
  state.reload.mockReset();
  state.move.mockReset();
  state.create
    .mockReset()
    .mockImplementation(({ status }: { status: Task["status"] }) =>
      task({ id: NEW_ID, status, title: "Untitled task", number: 0 }),
    );
});

afterEach(() => {
  expect(document.body).not.toHaveTextContent(RAW_SERVER_TEXT);
  onlineManager.setOnline(true);
  client.clear();
});

describe("BoardPage states", () => {
  it("shows the skeleton while loading", () => {
    state.isPending = true;
    renderPage();
    expect(board()).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("region", { name: /^To Do/ })).not.toBeInTheDocument();
  });

  it("shows four empty columns for an empty board", () => {
    renderPage();
    expect(screen.getByRole("region", { name: "To Do, 0 tasks" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Done, 0 tasks" })).toBeInTheDocument();
  });

  it.each([
    ["offline", "Could not load your board. Check your connection, then reload."],
    ["session_expired", "Could not load your board. Your session has expired. Reload the page."],
    ["unknown", "Could not load your board. Reload to try again."],
  ] as const)(
    "shows a %s load error in the board pane, and Reload tries again",
    (kind, message) => {
      state.error = { kind, message };
      renderPage();

      const alert = screen.getByRole("alert");
      expect(board()).toContainElement(alert);
      expect(alert).toHaveTextContent(message);
      fireEvent.click(screen.getByRole("button", { name: "Reload" }));
      expect(state.reload).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps a loaded board when a later refresh fails", () => {
    state.tasks = [task({})];
    state.error = { kind: "unknown", message: "Could not load your board. Reload to try again." };
    renderPage();

    expect(screen.getByRole("article", { name: "Write the brief" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says quietly that changes will be sent when the connection returns", () => {
    state.tasks = [task({})];
    renderPage();
    expect(screen.queryByText(/connection returns/)).not.toBeInTheDocument();

    act(() => {
      onlineManager.setOnline(false);
    });

    expect(
      screen.getByText("You are offline. Changes will be sent when the connection returns."),
    ).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Write the brief" })).toBeInTheDocument();

    act(() => {
      onlineManager.setOnline(true);
    });
    expect(screen.queryByText(/connection returns/)).not.toBeInTheDocument();
  });
});

describe("BoardPage actions", () => {
  it("creates from New task into To Do and opens the new task in the URL", () => {
    const router = renderPage();

    fireEvent.click(screen.getByRole("button", { name: "New task" }));

    expect(state.create).toHaveBeenCalledWith({ status: "todo" });
    expect(router.state.location.search).toBe(`?task=${NEW_ID}`);
  });

  it("creates from a column's + into that column and opens it", () => {
    const router = renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Add task to In Review" }));

    expect(state.create).toHaveBeenCalledWith({ status: "in_review" });
    expect(router.state.location.search).toBe(`?task=${NEW_ID}`);
  });

  it("opens a card in the URL, and Back closes it", async () => {
    const existing = task({});
    state.tasks = [existing];
    const router = renderPage();

    fireEvent.click(screen.getByRole("button", { name: existing.title }));
    expect(router.state.location.search).toBe(`?task=${existing.id}`);

    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.search).toBe("");
  });

  it("passes a move straight to the data layer", () => {
    const existing = task({});
    state.tasks = [existing];
    renderPage();

    fireEvent.click(
      screen.getByRole("button", { name: `Move ${existing.title} right to In Progress` }),
    );

    expect(state.move).toHaveBeenCalledWith({
      id: existing.id,
      status: "in_progress",
      position: expect.any(Number) as unknown,
    });
  });
});

describe("BoardPage before leaving", () => {
  it("asks before the page is closed while a task write is unsaved, and not after", async () => {
    renderPage();
    const wouldAsk = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(wouldAsk()).toBe(false);

    let answer!: () => void;
    const write = client.getMutationCache().build(client, {
      mutationKey: taskMutationKey,
      mutationFn: () =>
        new Promise<void>((resolve) => {
          answer = resolve;
        }),
    });
    const saved = act(() => write.execute(undefined));
    await waitFor(() => {
      expect(wouldAsk()).toBe(true);
    });

    answer();
    await saved;
    await waitFor(() => {
      expect(wouldAsk()).toBe(false);
    });
  });
});
