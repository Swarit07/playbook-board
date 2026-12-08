import { QueryClientProvider, onlineManager, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardLoadError, Task } from "../../src/features/board/data/types";
import { createQueryClient } from "../../src/lib/queryClient";

const state = vi.hoisted(() => ({
  tasks: [] as Task[],
  isPending: false,
  error: null as BoardLoadError | null,
  reload: vi.fn(),
  create: vi.fn(),
  move: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  loadSample: vi.fn(),
  isLoadingSample: false,
  saveStatus: "idle",
}));

/** Changes the board's data and re-renders the page, as a cache update would. */
const listeners = vi.hoisted(() => new Set<() => void>());
let version = 0;
function setBoard(change: () => void) {
  act(() => {
    change();
    version += 1;
    for (const listener of listeners) listener();
  });
}

vi.mock("../../src/features/board/data/useTasks", async () => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    useTasks: () => {
      useSyncExternalStore(subscribe, () => version);
      return {
        tasks: state.tasks,
        isPending: state.isPending,
        error: state.error,
        reload: state.reload,
      };
    },
  };
});
vi.mock("../../src/features/board/data/useCreateTask", () => ({
  useCreateTask: () => state.create,
}));
vi.mock("../../src/features/board/data/useMoveTask", () => ({
  useMoveTask: () => state.move,
}));
vi.mock("../../src/features/board/data/useUpdateTask", () => ({
  useUpdateTask: () => state.update,
}));
vi.mock("../../src/features/board/data/useLoadSampleBoard", () => ({
  useLoadSampleBoard: () => ({ load: state.loadSample, isLoading: state.isLoadingSample }),
}));
vi.mock("../../src/features/board/data/useDeleteTask", () => ({
  useDeleteTask: () => state.remove,
}));
vi.mock("../../src/features/board/data/useTaskSaveStatus", () => ({
  useTaskSaveStatus: () => state.saveStatus,
}));

const { BoardPage } = await import("../../src/features/board/BoardPage");
const { pendingDeletes } = await import("../../src/features/board/data/pendingDeletes");
const { saveFailures } = await import("../../src/features/board/data/saveFailures");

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

/** Starts again from a fresh page after changing the mocked state. */
function cleanupAndRender(change: () => void) {
  cleanup();
  change();
  renderPage();
}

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
  state.update.mockReset();
  state.remove.mockReset();
  state.loadSample.mockReset();
  state.isLoadingSample = false;
  localStorage.clear();
  state.saveStatus = "idle";
  // Like the real hook: the optimistic row is in the list straight away.
  state.create.mockReset().mockImplementation(({ status }: { status: Task["status"] }) => {
    const row = task({ id: NEW_ID, status, title: "Untitled task", number: 0 });
    state.tasks = [...state.tasks, row];
    return row;
  });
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

  it("holds the panes' space while loading with a placeholder no one can reach", () => {
    state.isPending = true;
    renderPage();
    expect(screen.queryByRole("region", { name: "Open work" })).not.toBeInTheDocument();
    const placeholder = document
      .querySelector('section[aria-label="Open work"]')
      ?.closest("[inert]");
    expect(placeholder).not.toBeNull();
    expect(placeholder).toHaveAttribute("aria-hidden", "true");
  });

  it("keeps a loaded board when a later refresh fails", () => {
    state.tasks = [task({})];
    state.error = { kind: "unknown", message: "Could not load your board. Reload to try again." };
    renderPage();

    expect(screen.getByRole("article", { name: "Write the brief" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the offline banner while offline, with the board still there", () => {
    state.tasks = [task({})];
    renderPage();
    expect(screen.queryByText(/connection returns/)).not.toBeInTheDocument();

    act(() => {
      onlineManager.setOnline(false);
    });

    expect(
      screen
        .getAllByRole("status")
        .some((region) =>
          /^You are offline\. Your changes are kept and will be sent when the connection returns\.$/.test(
            region.textContent.replace(/\s+/g, " ").trim(),
          ),
        ),
    ).toBe(true);
    expect(screen.getByRole("article", { name: "Write the brief" })).toBeInTheDocument();

    act(() => {
      onlineManager.setOnline(true);
    });
    expect(screen.queryByText(/connection returns/)).not.toBeInTheDocument();
  });
});

describe("BoardPage first visit and the sample board", () => {
  const GUEST = "guest-1";
  const SAMPLE_ID = "00000000-0000-4000-8000-0000000000c1";
  const remember = (ids: string[]) => {
    localStorage.setItem(`playbook:demo-tasks:${GUEST}`, JSON.stringify(ids));
  };

  it("shows the empty board, not four empty columns, once an empty board has loaded", () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "Your board is empty" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /^To Do,/ })).not.toBeInTheDocument();
  });

  it("shows neither while loading", () => {
    state.isPending = true;
    renderPage();
    expect(screen.queryByRole("heading", { name: "Your board is empty" })).not.toBeInTheDocument();
  });

  it("adds the first task in To Do and opens it with the title selected", async () => {
    const router = renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Add your first task" }));

    expect(state.create).toHaveBeenCalledWith({ status: "todo" });
    expect(router.state.location.search).toBe(`?task=${NEW_ID}`);
    const title = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Title" });
    await waitFor(() => {
      expect(title).toHaveFocus();
    });
    expect(title.selectionEnd - title.selectionStart).toBe("Untitled task".length);
  });

  it("loads the sample board, and both actions wait while it loads", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Load sample board" }));
    expect(state.loadSample).toHaveBeenCalledTimes(1);

    cleanupAndRender(() => {
      state.isLoadingSample = true;
    });
    expect(screen.getByRole("button", { name: "Load sample board" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add your first task" })).toBeDisabled();
  });

  it("counts a board whose last task waits to be deleted as empty", () => {
    const only = task({});
    state.tasks = [only];
    renderPage();
    expect(screen.getByRole("article", { name: only.title })).toBeInTheDocument();

    setBoard(() => {
      state.tasks = [];
    });

    expect(screen.getByRole("heading", { name: "Your board is empty" })).toBeInTheDocument();
  });

  it("shows the Demo data tag while a remembered sample task is on the board", () => {
    remember([SAMPLE_ID]);
    state.tasks = [task({ id: SAMPLE_ID })];
    renderPage();
    expect(screen.getByText("Demo data")).toBeInTheDocument();
  });

  it("shows no tag for the guest's own tasks or another guest's list", () => {
    localStorage.setItem("playbook:demo-tasks:someone-else", JSON.stringify([SAMPLE_ID]));
    state.tasks = [task({ id: SAMPLE_ID })];
    renderPage();
    expect(screen.queryByText("Demo data")).not.toBeInTheDocument();
  });

  it("forgets deleted sample tasks, and the tag goes with the last one", () => {
    const other = "00000000-0000-4000-8000-0000000000c2";
    remember([SAMPLE_ID, other]);
    const mine = task({ id: "00000000-0000-4000-8000-0000000000d1", title: "Mine" });
    state.tasks = [task({ id: SAMPLE_ID }), task({ id: other, title: "Other" }), mine];
    renderPage();

    setBoard(() => {
      state.tasks = [task({ id: other, title: "Other" }), mine];
    });
    expect(JSON.parse(localStorage.getItem(`playbook:demo-tasks:${GUEST}`) ?? "[]")).toEqual([
      other,
    ]);
    expect(screen.getByText("Demo data")).toBeInTheDocument();

    setBoard(() => {
      state.tasks = [mine];
    });
    expect(localStorage.getItem(`playbook:demo-tasks:${GUEST}`)).toBeNull();
    expect(screen.queryByText("Demo data")).not.toBeInTheDocument();
  });

  it("keeps a sample task that only waits to be deleted, so Undo keeps the tag", () => {
    remember([SAMPLE_ID]);
    const mine = task({ id: "00000000-0000-4000-8000-0000000000d1", title: "Mine" });
    state.tasks = [task({ id: SAMPLE_ID }), mine];
    renderPage();

    act(() => {
      pendingDeletes(client).set(SAMPLE_ID, { phase: "waiting", toastId: 1 });
    });
    setBoard(() => {
      state.tasks = [mine];
    });

    expect(localStorage.getItem(`playbook:demo-tasks:${GUEST}`)).not.toBeNull();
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
    state.tasks = [task({})];
    const router = renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Add task to In Review" }));

    expect(state.create).toHaveBeenCalledWith({ status: "in_review" });
    expect(router.state.location.search).toBe(`?task=${NEW_ID}`);
  });

  it("opens a card in the URL, and Back closes it", async () => {
    const existing = task({});
    state.tasks = [existing];
    const router = renderPage();

    fireEvent.click(within(board()).getByRole("button", { name: existing.title }));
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

describe("BoardPage drawer and the URL", () => {
  const dialog = () => screen.queryByRole("dialog");
  const titleField = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Title" });
  const FOREIGN = "00000000-0000-4000-8000-0000000000ff";

  it("opens a card's drawer, and Close goes back to the entry before it", async () => {
    const existing = task({});
    state.tasks = [existing];
    const router = renderPage();

    fireEvent.click(within(board()).getByRole("button", { name: existing.title }));
    expect(router.state.location.search).toBe(`?task=${existing.id}`);
    expect(await screen.findByRole("dialog", { name: existing.title })).toBeInTheDocument();
    expect(titleField().selectionEnd).toBe(titleField().selectionStart);

    fireEvent.click(screen.getByRole("button", { name: "Close task" }));

    await waitFor(() => {
      expect(router.state.location.search).toBe("");
    });
    expect(router.state.historyAction).toBe("POP");
  });

  it("opens a task named in the address, and closing replaces the entry", async () => {
    const existing = task({});
    state.tasks = [existing];
    const router = renderPage(`/?task=${existing.id}`);

    expect(await screen.findByRole("dialog", { name: existing.title })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close task" }));

    await waitFor(() => {
      expect(router.state.location.search).toBe("");
    });
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it.each([
    ["not a UUID", "not-a-task<b>x</b>"],
    ["an unknown task", "00000000-0000-4000-8000-000000000999"],
    ["another guest's task", FOREIGN],
  ])("treats %s the same: no drawer, the value removed, nothing said", async (_case, value) => {
    state.tasks = [task({})];
    const router = renderPage(`/?task=${encodeURIComponent(value)}`);

    await waitFor(() => {
      expect(router.state.location.search).toBe("");
    });
    expect(router.state.historyAction).toBe("REPLACE");
    expect(dialog()).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(value);
  });

  it("waits for the board to load before deciding a task is unknown", async () => {
    const existing = task({});
    state.isPending = true;
    const router = renderPage(`/?task=${existing.id}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(router.state.location.search).toBe(`?task=${existing.id}`);

    setBoard(() => {
      state.isPending = false;
      state.tasks = [existing];
    });

    expect(await screen.findByRole("dialog", { name: existing.title })).toBeInTheDocument();
  });

  it("opens a new task with its title selected, and closes it if the create is rolled back", async () => {
    state.saveStatus = "saving";
    const router = renderPage();

    fireEvent.click(screen.getByRole("button", { name: "New task" }));

    await screen.findByRole("dialog", { name: "Untitled task" });
    await waitFor(() => {
      expect(document.activeElement).toBe(titleField());
    });
    expect(titleField().selectionStart).toBe(0);
    expect(titleField().selectionEnd).toBe("Untitled task".length);

    setBoard(() => {
      state.tasks = [];
      state.saveStatus = "idle";
    });

    await waitFor(() => {
      expect(router.state.location.search).toBe("");
    });
    expect(screen.queryByRole("textbox", { name: "Title" })).not.toBeInTheDocument();
  });

  it("saves the title, priority, due date and description through one edit", async () => {
    const existing = task({});
    state.tasks = [existing];
    renderPage(`/?task=${existing.id}`);
    await screen.findByRole("dialog");

    fireEvent.change(titleField(), { target: { value: "Write the launch brief" } });
    fireEvent.keyDown(titleField(), { key: "Enter" });
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Priority" })).getByRole("radio", {
        name: "Urgent",
      }),
    );
    const description = screen.getByRole("textbox", { name: "Description" });
    fireEvent.change(description, { target: { value: "Notes" } });
    fireEvent.blur(description);

    expect(state.update.mock.calls.map((call: unknown[]) => call[0])).toEqual([
      { id: existing.id, patch: { title: "Write the launch brief" } },
      { id: existing.id, patch: { priority: "urgent" } },
      { id: existing.id, patch: { description: "Notes" } },
    ]);
  });

  it("moves the card to the bottom of the new column on a status change", async () => {
    const existing = task({});
    state.tasks = [
      existing,
      task({ id: "00000000-0000-4000-8000-000000000002", status: "done", position: 5000 }),
    ];
    renderPage(`/?task=${existing.id}`);
    fireEvent.click(await screen.findByRole("button", { name: "Status: To Do" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Done" }));

    await waitFor(() => {
      expect(state.move).toHaveBeenCalledTimes(1);
    });
    const [{ id, status, position }] = state.move.mock.calls[0] as [
      { id: string; status: string; position: number },
    ];
    expect([id, status]).toEqual([existing.id, "done"]);
    expect(position).toBeGreaterThan(5000);
    expect(state.update).not.toHaveBeenCalled();
  });

  /** A dialog that opens and takes focus, as the session confirmation or the command menu does. */
  function otherDialog() {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "alertdialog");
    const button = document.createElement("button");
    button.textContent = "Keep";
    dialog.append(button);
    document.body.append(dialog);
    button.focus();
    return {
      button,
      remove: () => {
        dialog.remove();
      },
    };
  }

  /** Base UI moves focus once the close animation is done. */
  const afterClose = async () => {
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
  };

  it("returns focus to the card after a drawer opened from the address closes", async () => {
    const existing = task({});
    state.tasks = [existing];
    renderPage(`/?task=${existing.id}`);
    await screen.findByRole("dialog");

    fireEvent.click(screen.getByRole("button", { name: "Close task" }));
    await afterClose();

    expect(within(board()).getByRole("button", { name: existing.title })).toHaveFocus();
  });

  it("returns focus to the card in its new column after a status change", async () => {
    const existing = task({});
    state.tasks = [existing];
    state.move.mockImplementation(({ status }: { status: Task["status"] }) => {
      setBoard(() => {
        state.tasks = [{ ...existing, status }];
      });
    });
    renderPage(`/?task=${existing.id}`);
    fireEvent.click(await screen.findByRole("button", { name: "Status: To Do" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Done" }));
    await waitFor(() => {
      expect(state.move).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Close task" }));
    await afterClose();

    const done = screen.getByRole("region", { name: /^Done,/ });
    expect(within(done).getByRole("button", { name: existing.title })).toHaveFocus();
  });

  it("falls back to the column's + when the card is gone, never the page", async () => {
    const existing = task({ status: "in_review" });
    const elsewhere = task({ id: "00000000-0000-4000-8000-0000000000e1", title: "Elsewhere" });
    state.tasks = [existing, elsewhere];
    renderPage(`/?task=${existing.id}`);
    await screen.findByRole("dialog");

    setBoard(() => {
      state.tasks = [elsewhere];
    });
    await afterClose();

    expect(screen.getByRole("button", { name: "Add task to In Review" })).toHaveFocus();
  });

  describe("Delete", () => {
    const ids = {
      first: "00000000-0000-4000-8000-000000000011",
      second: "00000000-0000-4000-8000-000000000012",
      third: "00000000-0000-4000-8000-000000000013",
    };
    const column = () => [
      task({ id: ids.first, title: "First", position: 1000 }),
      task({ id: ids.second, title: "Second", position: 2000 }),
      task({ id: ids.third, title: "Third", position: 3000 }),
    ];
    /** Like the real hook: the card leaves the board at once; Undo brings it back. */
    function deletesLikeTheHook() {
      const before = state.tasks;
      let undo: () => void = () => undefined;
      state.remove.mockImplementation((id: string, onUndo: () => void) => {
        undo = () => {
          onUndo();
          setBoard(() => {
            state.tasks = before;
          });
        };
        setBoard(() => {
          state.tasks = state.tasks.filter((t) => t.id !== id);
        });
      });
      return () => {
        undo();
      };
    }

    it("closes the drawer once and moves focus to the next card in the column", async () => {
      state.tasks = column();
      deletesLikeTheHook();
      const router = renderPage();
      fireEvent.click(within(board()).getByRole("button", { name: "Second" }));
      await screen.findByRole("dialog");

      fireEvent.click(screen.getByRole("button", { name: "Delete task" }));

      expect(state.remove).toHaveBeenCalledWith(ids.second, expect.any(Function));
      await afterClose();
      expect(router.state.location.search).toBe("");
      expect(router.state.historyAction).toBe("POP");
      expect(within(board()).getByRole("button", { name: "Third" })).toHaveFocus();
    });

    it("moves focus to the column's + when its only card goes", async () => {
      const elsewhere = task({
        id: "00000000-0000-4000-8000-0000000000e1",
        title: "Elsewhere",
        status: "done",
      });
      state.tasks = [column()[0] as Task, elsewhere];
      deletesLikeTheHook();
      renderPage(`/?task=${ids.first}`);
      await screen.findByRole("dialog");

      fireEvent.click(screen.getByRole("button", { name: "Delete task" }));
      await afterClose();

      expect(screen.getByRole("button", { name: "Add task to To Do" })).toHaveFocus();
    });

    it("moves focus to Add your first task when the board's last task goes", async () => {
      state.tasks = [column()[0] as Task];
      deletesLikeTheHook();
      renderPage(`/?task=${ids.first}`);
      await screen.findByRole("dialog");

      fireEvent.click(screen.getByRole("button", { name: "Delete task" }));
      await afterClose();

      expect(screen.getByRole("heading", { name: "Your board is empty" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Add your first task" })).toHaveFocus();
    });

    it("Undo brings the card back and focus with it", async () => {
      state.tasks = column();
      const undo = deletesLikeTheHook();
      renderPage(`/?task=${ids.second}`);
      await screen.findByRole("dialog");
      fireEvent.click(screen.getByRole("button", { name: "Delete task" }));
      await afterClose();

      undo();

      await waitFor(() => {
        expect(within(board()).getByRole("button", { name: "Second" })).toHaveFocus();
      });
    });

    it("Undo pressed while the drawer is still closing keeps focus on the card it brought back", async () => {
      state.tasks = column();
      const undo = deletesLikeTheHook();
      renderPage(`/?task=${ids.second}`);
      await screen.findByRole("dialog");
      fireEvent.click(screen.getByRole("button", { name: "Delete task" }));
      // Before the close ends: Undo's refocus comes first, the drawer's final focus after it.
      act(() => {
        undo();
      });
      await afterClose();

      expect(within(board()).getByRole("button", { name: "Second" })).toHaveFocus();
    });

    it("leaves focus in a dialog opened while the drawer was closing", async () => {
      state.tasks = column();
      renderPage(`/?task=${ids.second}`);
      await screen.findByRole("dialog");
      fireEvent.click(screen.getByRole("button", { name: "Close task" }));
      const other = otherDialog();

      await afterClose();

      expect(other.button).toHaveFocus();
      other.remove();
    });

    it("treats a task waiting to be deleted as not found in the address", async () => {
      const [first] = column();
      state.tasks = [first as Task];
      state.saveStatus = "saving";
      act(() => {
        pendingDeletes(client).set(ids.first, { phase: "sending" });
      });
      const router = renderPage(`/?task=${ids.first}`);

      await waitFor(() => {
        expect(router.state.location.search).toBe("");
      });
      expect(router.state.historyAction).toBe("REPLACE");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("shows the open task's failed save inside the drawer, and Retry there retries", async () => {
    const existing = task({});
    state.tasks = [existing];
    const retry = vi.fn();
    renderPage(`/?task=${existing.id}`);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();

    act(() => {
      saveFailures(client).add(existing.id, ["title"], "Could not save the change.", retry);
    });

    const alert = within(dialog).getByRole("alert");
    expect(alert).toHaveTextContent("Could not save the change.");
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the save status for the open task", async () => {
    const existing = task({});
    state.tasks = [existing];
    state.saveStatus = "saving";
    renderPage(`/?task=${existing.id}`);

    expect(await screen.findByTestId("drawer-save-status")).toHaveTextContent("Saving…");
  });
});

describe("BoardPage filters and summary", () => {
  const urgent = task({
    id: "00000000-0000-4000-8000-000000000011",
    title: "Fix the outage",
    priority: "urgent",
  });
  const low = task({
    id: "00000000-0000-4000-8000-000000000012",
    title: "Tidy the docs",
    priority: "low",
    position: 2000,
  });
  const summaryText = () => screen.getByRole("list", { name: "Board summary" }).textContent;

  it("shows only matching tasks, while the summary counts the whole board", () => {
    state.tasks = [urgent, low];
    renderPage("/?f=urgent");

    expect(within(board()).getAllByRole("article")).toHaveLength(1);
    expect(within(board()).getByRole("article", { name: "Fix the outage" })).toBeInTheDocument();
    expect(within(board()).getByRole("region", { name: "To Do, 1 task" })).toBeInTheDocument();
    expect(summaryText()).toContain("2 tasks");
  });

  it("says nothing matches, and Clear filters shows every task again", () => {
    state.tasks = [urgent, low];
    renderPage("/?q=nothing-like-this");

    const notice = screen.getByText("No tasks match these filters.");
    fireEvent.click(
      within(notice.parentElement ?? board()).getByRole("button", { name: "Clear filters" }),
    );

    expect(screen.queryByText("No tasks match these filters.")).not.toBeInTheDocument();
    expect(within(board()).getAllByRole("article")).toHaveLength(2);
  });

  it("keeps the open task on the board even when the filters would hide it", () => {
    state.tasks = [urgent, low];
    renderPage(`/?f=urgent&task=${low.id}`);
    expect(document.querySelector(`[data-task-id="${low.id}"]`)).not.toBeNull();
    expect(document.querySelectorAll("[data-task-id]")).toHaveLength(2);
  });

  it("hides a filtered-out task once no drawer is open", () => {
    state.tasks = [urgent, low];
    renderPage("/?f=urgent");
    expect(document.querySelector(`[data-task-id="${low.id}"]`)).toBeNull();
  });

  it("shows the empty board, not No matches, when there are no tasks at all", () => {
    renderPage("/?q=nothing-like-this");
    expect(screen.getByRole("heading", { name: "Your board is empty" })).toBeInTheDocument();
    expect(screen.queryByText("No tasks match these filters.")).not.toBeInTheDocument();
  });

  it("updates the summary and the columns in the same render when a card moves", () => {
    state.tasks = [urgent, low];
    renderPage();
    expect(summaryText()).toContain("0 done");

    setBoard(() => {
      state.tasks = [{ ...urgent, status: "done" }, low];
    });

    expect(summaryText()).toContain("1 done");
    expect(summaryText()).toContain("50% complete");
    expect(within(board()).getByRole("region", { name: "Done, 1 task" })).toBeInTheDocument();
    expect(within(board()).getByRole("region", { name: "To Do, 1 task" })).toBeInTheDocument();
  });
});
