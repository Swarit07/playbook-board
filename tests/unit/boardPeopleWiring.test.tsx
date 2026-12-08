import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissAllToasts } from "../../src/components/toast/toastStore";
import type { Task } from "../../src/features/board/data/types";
import { saveFailures } from "../../src/features/board/data/saveFailures";
import { createQueryClient } from "../../src/lib/queryClient";
import { queryKeys } from "../../src/lib/queryKeys";
import { createFakeServer, deferred, failure, ok, RAW } from "./helpers/fakeServer";
import { makeTask } from "./helpers/tasks";

const server = createFakeServer();
vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: server.client } }));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T1 = uuid(1);
const ADA = uuid(11);
const BO = uuid(12);
const CY = uuid(13);
const BUG = uuid(21);
const DOCS = uuid(22);
const UI = uuid(23);

const state = vi.hoisted(() => ({
  tasks: [] as Task[],
  /** Every `set` the assignee picker made: task, next, shown. */
  sets: [] as [string, readonly string[], readonly string[]][],
  /** The same for the label picker. */
  labelSets: [] as [string, readonly string[], readonly string[]][],
}));

vi.mock("../../src/features/board/data/useTasks", () => ({
  useTasks: () => ({ tasks: state.tasks, isPending: false, error: null, reload: vi.fn() }),
}));
// The real assignee writes, with each call recorded on its way through.
vi.mock("../../src/features/team/data/useMembers", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/features/team/data/useMembers")>();
  return {
    ...real,
    useAssigneeWrites: () => {
      const writes = real.useAssigneeWrites();
      return {
        ...writes,
        set: (taskId: string, next: readonly string[], shown: readonly string[]) => {
          state.sets.push([taskId, [...next], [...shown]]);
          writes.set(taskId, next, shown);
        },
      };
    },
  };
});

vi.mock("../../src/features/labels/data/useLabels", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/features/labels/data/useLabels")>();
  return {
    ...real,
    useTaskLabelWrites: () => {
      const writes = real.useTaskLabelWrites();
      return {
        ...writes,
        set: (taskId: string, next: readonly string[], shown: readonly string[]) => {
          state.labelSets.push([taskId, [...next], [...shown]]);
          writes.set(taskId, next, shown);
        },
      };
    },
  };
});

const { BoardPage } = await import("../../src/features/board/BoardPage");

let client: QueryClient;

function seed() {
  const at = (n: number) => `2026-12-0${String(n)}T00:00:00Z`;
  state.tasks = [makeTask({ id: T1, number: 1, title: "Write the brief" })];
  server.db.tasks.push({ id: T1 });
  server.db.team_members.push(
    { id: ADA, name: "Ada", color: "blue", user_id: "guest-1", created_at: at(1) },
    { id: BO, name: "Bo", color: "green", user_id: "guest-1", created_at: at(2) },
    { id: CY, name: "Cy", color: "amber", user_id: "guest-1", created_at: at(3) },
  );
  server.db.labels.push(
    { id: BUG, name: "Bug", color: "orange", user_id: "guest-1", created_at: at(1) },
    { id: DOCS, name: "Docs", color: "gray", user_id: "guest-1", created_at: at(2) },
    { id: UI, name: "UI", color: "violet", user_id: "guest-1", created_at: at(3) },
  );
  server.db.task_assignees.push({ task_id: T1, member_id: ADA, user_id: "guest-1" });
  server.db.task_labels.push({ task_id: T1, label_id: BUG, user_id: "guest-1" });
}

function renderPage(path = `/?task=${T1}`) {
  const router = createMemoryRouter([{ path: "/", Component: BoardPage }], {
    initialEntries: [path],
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

async function frame() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Opens a picker once the drawer shows `name`, and returns its popup. */
async function openPicker(name: string, popupName: "Assignees" | "Labels") {
  const trigger = await screen.findByRole("combobox", { name });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: "ArrowDown", code: "ArrowDown" });
  const popup = await screen.findByRole("dialog", { name: popupName }).catch(() => null);
  await frame();
  return popup ?? document.body;
}

const openAssignees = (name: string) => openPicker(name, "Assignees");

/** The ids whose rows the person sees selected in `popup`, read during the click. */
function watchSelected(popup: HTMLElement, ids: Record<string, string>) {
  const seen = { ids: [] as string[] };
  const look = () => {
    seen.ids = within(popup)
      .getAllByRole("option")
      .filter((row) => row.getAttribute("aria-selected") === "true")
      .map((row) => Object.entries(ids).find(([n]) => row.textContent.endsWith(n))?.[1] ?? "");
  };
  document.addEventListener("click", look, true);
  return {
    seen,
    stop: () => {
      document.removeEventListener("click", look, true);
    },
  };
}

const option = (scope: HTMLElement, name: string) =>
  within(scope).getByRole("option", { name: new RegExp(name) });

const assignedOnServer = () =>
  server.db.task_assignees
    .filter((row) => row.task_id === T1)
    .map((row) => row.member_id)
    .sort();

beforeEach(() => {
  server.reset();
  state.sets = [];
  state.labelSets = [];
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

describe("the drawer's pickers send what they showed", () => {
  it("shown is the selection the picker rendered at the click", async () => {
    renderPage();
    const popup = await openAssignees("Assignees: Ada");
    fireEvent.click(option(popup, "Bo"));

    expect(state.sets).toEqual([[T1, [ADA, BO], [ADA]]]);
    await waitFor(() => {
      expect(assignedOnServer()).toEqual([ADA, BO].sort());
    });
  });

  it("shown is what was on screen, not what the cache holds when the click lands", async () => {
    renderPage();
    const popup = await openAssignees("Assignees: Ada");
    // What the person sees selected at the moment of the click.
    let onScreen: string[] = [];
    const ids: Record<string, string> = { Ada: ADA, Bo: BO, Cy: CY };
    const look = () => {
      onScreen = within(popup)
        .getAllByRole("option")
        .filter((row) => row.getAttribute("aria-selected") === "true")
        .map((row) => Object.entries(ids).find(([n]) => row.textContent.endsWith(n))?.[1] ?? "");
    };
    document.addEventListener("click", look, true);
    // Another tab assigned Cy: the cache changes, and the click comes before any re-render.
    client.setQueryData(queryKeys.taskAssignees(), [
      { taskId: T1, refId: ADA },
      { taskId: T1, refId: CY },
    ]);
    fireEvent.click(option(popup, "Bo"));
    document.removeEventListener("click", look, true);

    const [, , shown] = state.sets[0] ?? [];
    expect([...(shown ?? [])].sort()).toEqual([...onScreen].sort());
  });

  it("labels: shown is the selection the picker rendered at the click", async () => {
    renderPage();
    const popup = await openPicker("Labels: Bug", "Labels");
    fireEvent.click(option(popup, "Docs"));

    expect(state.labelSets).toEqual([[T1, [BUG, DOCS], [BUG]]]);
    await waitFor(() => {
      expect(
        server.db.task_labels
          .filter((r) => r.task_id === T1)
          .map((r) => r.label_id)
          .sort(),
      ).toEqual([BUG, DOCS].sort());
    });
  });

  it("labels: shown is what was on screen, not what the cache holds when the click lands", async () => {
    renderPage();
    const popup = await openPicker("Labels: Bug", "Labels");
    const watch = watchSelected(popup, { Bug: BUG, Docs: DOCS, UI });
    // Another tab added UI: the cache changes, and the click comes before any re-render.
    client.setQueryData(queryKeys.taskLabels(), [
      { taskId: T1, refId: BUG },
      { taskId: T1, refId: UI },
    ]);
    fireEvent.click(option(popup, "Docs"));
    watch.stop();

    const [, , shown] = state.labelSets[0] ?? [];
    expect([...(shown ?? [])].sort()).toEqual([...watch.seen.ids].sort());
    // Never every label: UI stays on the task, whatever was on screen.
    expect(shown).not.toContain(UI);
  });

  it("two picks before a re-render share one shown, and both are saved", async () => {
    renderPage();
    const popup = await openAssignees("Assignees: Ada");
    fireEvent.click(option(popup, "Bo"));
    fireEvent.click(option(popup, "Cy"));

    expect(state.sets).toHaveLength(2);
    await waitFor(() => {
      expect(assignedOnServer()).toEqual([ADA, BO, CY].sort());
    });
    await screen.findByRole("combobox", { name: "Assignees: Ada, Bo, Cy" });
  });
});

describe("the team and labels as they load", () => {
  it("cards show their people once the lists arrive", async () => {
    renderPage("/");
    const card = await screen.findByRole("article", { name: "Write the brief" });
    await waitFor(() => {
      expect(within(card).getByRole("list", { name: "Labels" })).toHaveTextContent("Bug");
    });
  });

  it(
    "a list that fails to load is said once on the board and in the drawer, and Retry loads it",
    {
      timeout: 10_000,
    },
    async () => {
      let failing = true;
      server.state.intercept = (call) =>
        failing && call.table === "team_members" && call.op === "select" ? failure(500) : undefined;
      renderPage();

      // Reads retry once before failing.
      const alerts = await screen.findAllByText(
        /Could not load your team and labels\./,
        undefined,
        {
          timeout: 4000,
        },
      );
      // Once for the board, once in the drawer, which covers the board's alert.
      expect(alerts).toHaveLength(2);
      expect(screen.getByRole("combobox", { name: "Assignees: unavailable" })).toBeDisabled();
      expect(screen.getByRole("combobox", { name: "Labels: unavailable" })).toBeDisabled();
      // The board still works; its cards are behind the open drawer.
      expect(
        screen.getByRole("article", { name: "Write the brief", hidden: true }),
      ).toBeInTheDocument();

      failing = false;
      const drawer = screen.getByRole("dialog");
      fireEvent.click(within(drawer).getByRole("button", { name: "Retry" }));
      await waitFor(() => {
        expect(screen.queryByText(/Could not load your team and labels\./)).toBeNull();
      });
      await screen.findByRole("combobox", { name: "Assignees: Ada" });
    },
  );

  it("a label name another tab took is said in the drawer without Retry, nothing attached", async () => {
    renderPage();
    const trigger = await screen.findByRole("combobox", { name: "Labels: Bug" });
    // Another tab creates Notes after this one loaded the labels.
    server.db.labels.push({
      id: uuid(29),
      name: "Notes",
      color: "gray",
      user_id: "guest-1",
      created_at: "2026-12-05T00:00:00Z",
    });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "ArrowDown", code: "ArrowDown" });
    const search = await screen.findByRole("combobox", { name: "Search labels" });
    await frame();
    fireEvent.change(search, { target: { value: "notes" } });
    await frame();
    fireEvent.click(await screen.findByRole("option", { name: 'Create "notes"' }));

    const drawer = screen.getByRole("dialog", { name: /Write the brief/ });
    const alert = await within(drawer).findByRole("alert");
    expect(alert).toHaveTextContent("A label with that name already exists.");
    expect(within(alert).queryByRole("button", { name: "Retry" })).toBeNull();
    await waitFor(() => {
      expect(client.isMutating()).toBe(0);
    });
    expect(server.db.labels.filter((l) => l.name?.toLowerCase() === "notes")).toHaveLength(1);
    expect(server.db.task_labels.filter((r) => r.task_id === T1)).toHaveLength(1);

    // Closed and opened again, the drawer does not say it again.
    fireEvent.click(within(drawer).getByRole("button", { name: "Close task" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    const card = screen.getByRole("article", { name: "Write the brief" });
    fireEvent.click(within(card).getByRole("button", { name: "Write the brief" }));
    const reopened = await screen.findByRole("dialog", { name: /Write the brief/ });
    await frame();
    expect(within(reopened).queryByRole("alert")).toBeNull();
  });

  it("a failed background read of a loaded list raises no alert", async () => {
    renderPage();
    await screen.findByRole("combobox", { name: "Assignees: Ada" });
    server.state.intercept = (call) =>
      call.table === "team_members" && call.op === "select" ? failure(500) : undefined;
    await act(async () => {
      await client.refetchQueries({ queryKey: queryKeys.members() });
    });
    await waitFor(
      () => {
        expect(client.getQueryState(queryKeys.members())?.status).toBe("error");
      },
      { timeout: 4000 },
    );
    expect(screen.queryByText(/Could not load your team and labels\./)).toBeNull();
    expect(screen.getByRole("combobox", { name: "Assignees: Ada" })).toBeEnabled();
  });

  it("a notice that arrived while the drawer was closed is not shown when it opens (N-a)", async () => {
    renderPage("/");
    const card = await screen.findByRole("article", { name: "Write the brief" });
    act(() => {
      saveFailures(client).add(
        T1,
        ["assignees"],
        "A person in this change no longer exists.",
        null,
      );
    });
    fireEvent.click(within(card).getByRole("button", { name: "Write the brief" }));
    const drawer = await screen.findByRole("dialog", { name: /Write the brief/ });
    await frame();
    expect(within(drawer).queryByRole("alert")).toBeNull();
  });

  it("the pickers say they are loading, disabled, until the lists arrive", async () => {
    const held = deferred<null>();
    server.state.intercept = (call) =>
      call.table === "labels" && call.op === "select"
        ? held.promise.then(() => ok(server.db.labels))
        : undefined;
    renderPage();
    expect(await screen.findByRole("combobox", { name: "Assignees: loading" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Labels: loading" })).toBeDisabled();
    await act(async () => {
      held.resolve(null);
      await Promise.resolve();
    });
    expect(await screen.findByRole("combobox", { name: "Assignees: Ada" })).toBeEnabled();
  });
});
