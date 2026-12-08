import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardLoadError, Task } from "../../src/features/board/data/types";
import { createQueryClient } from "../../src/lib/queryClient";
import { makeTask } from "./helpers/tasks";

const USER_ID = "user-id-never-in-the-dom";
const ACCESS_TOKEN = "access-token-never-in-the-dom";
const REFRESH_TOKEN = "refresh-token-never-in-the-dom";

const state = vi.hoisted(() => ({
  tasks: [] as Task[],
  isPending: false,
  error: null as BoardLoadError | null,
  reload: vi.fn(),
  getSession: vi.fn(),
}));

vi.mock("../../src/features/board/data/useTasks", () => ({
  useTasks: () => ({
    tasks: state.tasks,
    isPending: state.isPending,
    error: state.error,
    reload: state.reload,
  }),
}));

vi.mock("../../src/lib/supabase", () => ({
  supabase: { ok: true, client: { auth: { getSession: state.getSession } } },
}));

const { InsightsPage } = await import("../../src/features/insights/InsightsPage");

let client: QueryClient;

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
}

function renderPage() {
  const router = createMemoryRouter(
    [
      { path: "/insights", element: <InsightsPage /> },
      { path: "/", element: <Where /> },
    ],
    { initialEntries: ["/insights"] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  client = createQueryClient();
  state.tasks = [];
  state.isPending = false;
  state.error = null;
  state.reload.mockReset();
  state.getSession.mockReset().mockResolvedValue({
    data: {
      session: {
        access_token: ACCESS_TOKEN,
        refresh_token: REFRESH_TOKEN,
        user: { id: USER_ID, created_at: "2026-12-07T08:00:00Z" },
      },
    },
    error: null,
  });
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  client.clear();
});

const tasks = (): Task[] => [
  makeTask({ id: "a", title: "Write the notes", due_date: "2026-12-30", user_id: USER_ID }),
  makeTask({ id: "b", title: "Ship it", status: "done", user_id: USER_ID }),
];

describe("InsightsPage", () => {
  it("shows a loading state and no widgets while the board loads", async () => {
    state.isPending = true;
    renderPage();
    expect(await screen.findByRole("status", { name: "Loading tasks" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Insights" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: "Flow" })).not.toBeInTheDocument();
  });

  it("shows fixed load-error copy with Reload, and no widgets", async () => {
    state.error = { kind: "unknown", message: "Could not load your board. Reload to try again." };
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load your board.");
    expect(screen.queryByRole("heading", { level: 2, name: "Flow" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(state.reload).toHaveBeenCalledTimes(1);
  });

  it("renders every widget from the loaded tasks", async () => {
    state.tasks = tasks();
    renderPage();
    expect(await screen.findByRole("heading", { level: 2, name: "Flow" })).toBeInTheDocument();
    for (const name of ["Completion", "By label", "Due next", "Priority mix", "Session"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument();
    }
    expect(screen.getByText("Guest session active")).toBeInTheDocument();
  });

  it("renders the widgets for a loaded board with no tasks", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { level: 2, name: "Flow" })).toBeInTheDocument();
  });

  it("opens a task on the board with ?task=<id>, as a new history entry", async () => {
    state.tasks = tasks();
    const router = renderPage();
    const row = await screen.findByRole("button", { name: /Write the notes, To Do/ });
    fireEvent.click(row);
    expect(await screen.findByTestId("where")).toHaveTextContent("/?task=a");
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe("/insights");
  });

  it("never puts the user id or a token in the DOM", async () => {
    state.tasks = tasks();
    renderPage();
    await screen.findByRole("heading", { level: 2, name: "Flow" });
    const html = document.body.innerHTML;
    for (const secret of [USER_ID, ACCESS_TOKEN, REFRESH_TOKEN]) {
      expect(html).not.toContain(secret);
    }
  });
});
