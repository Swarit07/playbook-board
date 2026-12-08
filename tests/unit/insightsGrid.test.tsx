import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { InsightsGrid } from "../../src/features/insights/components/InsightsGrid";
import type { SessionInfo } from "../../src/features/insights/components/widgets";
import { DEFAULT_ORDER } from "../../src/features/insights/widgetOrder";
import type { Task } from "../../src/features/board/data/types";
import { makeLabel } from "./helpers/people";
import { makeTask } from "./helpers/tasks";

const KEY = "insights-order:guest";
const ONLINE: SessionInfo = {
  active: true,
  startedAt: null,
  isOnline: true,
  hasUnsavedChanges: false,
};
const TODAY = "2026-12-07";
const TITLES = ["Flow", "Completion", "By label", "Due next", "Priority mix", "Session"];

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => {
      data.clear();
    },
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  // jsdom has no layout: stack the widgets in one column so the keyboard can find neighbors.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function rect(
    this: Element,
  ) {
    if (!this.hasAttribute("data-widget")) return new DOMRect();
    const index = [...(this.parentElement?.children ?? [])].indexOf(this);
    return new DOMRect(0, index * 300, 400, 280);
  });
});

afterAll(() => {
  vi.restoreAllMocks();
});

const board = (): Task[] => [
  makeTask({
    id: "a",
    title: "Write the notes",
    status: "todo",
    priority: "high",
    due_date: "2026-12-05",
  }),
  makeTask({
    id: "b",
    title: "Ship it",
    status: "in_progress",
    priority: "urgent",
    due_date: "2026-12-09",
  }),
  makeTask({ id: "c", title: "Check copy", status: "done", priority: "low" }),
];

function renderGrid(
  options: {
    tasks?: Task[];
    storage?: Storage | null;
    onOpenTask?: (id: string) => void;
    session?: Partial<SessionInfo>;
  } = {},
) {
  const label = makeLabel({ id: "lab", name: "Docs", color: "amber" });
  return render(
    <InsightsGrid
      tasks={options.tasks ?? board()}
      today={TODAY}
      labels={[label]}
      taskLabels={new Map([["a", ["lab"]]])}
      session={{ ...ONLINE, ...options.session }}
      storageKey={KEY}
      storage={options.storage === undefined ? memoryStorage() : options.storage}
      onOpenTask={options.onOpenTask ?? (() => undefined)}
    />,
  );
}

const titlesOnScreen = () =>
  screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);

const liveText = () =>
  screen
    .getAllByRole("status")
    .map((region) => region.textContent)
    .join(" ");

async function key(code: string, target: Element | Document = document) {
  await act(async () => {
    fireEvent.keyDown(target, { code, key: code === "Space" ? " " : code });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function lift(title: string) {
  const handle = screen.getByRole("button", { name: `Move ${title} widget` });
  handle.focus();
  await key("Space", handle);
}

describe("InsightsGrid", () => {
  it("shows the six widgets as named regions in the default order", () => {
    renderGrid();
    expect(titlesOnScreen()).toEqual(TITLES);
    for (const title of TITLES) {
      expect(screen.getByRole("region", { name: title })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: `Move ${title} widget` })).toBeInTheDocument();
    }
  });

  it("reorders by keyboard, announces each step and saves the order", async () => {
    const storage = memoryStorage();
    renderGrid({ storage });
    await lift("Flow");
    expect(liveText()).toContain("Picked up Flow widget. Position 1 of 6.");
    await key("ArrowDown");
    expect(liveText()).toContain("Flow widget: position 2 of 6.");
    await key("Space");
    expect(liveText()).toContain("Moved Flow widget to position 2 of 6.");
    expect(titlesOnScreen().slice(0, 2)).toEqual(["Completion", "Flow"]);
    expect(JSON.parse(storage.getItem(KEY) ?? "[]")).toEqual([
      "completion",
      "flow",
      "by_label",
      "due_next",
      "priority_mix",
      "session",
    ]);
  });

  it("moves one place per arrow press, either way, and stops at the ends", async () => {
    renderGrid();
    await lift("Completion");
    await key("ArrowRight");
    await key("ArrowRight");
    expect(liveText()).toContain("Completion widget: position 4 of 6.");
    await key("ArrowLeft");
    await key("ArrowUp");
    await key("ArrowUp");
    await key("ArrowUp");
    expect(liveText()).toContain("Completion widget: position 1 of 6.");
    await key("Space");
    expect(titlesOnScreen().slice(0, 2)).toEqual(["Completion", "Flow"]);
  });

  it("Escape cancels a keyboard move and saves nothing", async () => {
    const storage = memoryStorage();
    renderGrid({ storage });
    await lift("Flow");
    await key("ArrowDown");
    await key("Escape");
    expect(liveText()).toContain("Cancelled. Flow widget is back in position 1 of 6.");
    expect(titlesOnScreen()).toEqual(TITLES);
    expect(storage.getItem(KEY)).toBeNull();
  });

  it("keeps the saved order across a remount", () => {
    const storage = memoryStorage({ [KEY]: JSON.stringify(["session", "due_next"]) });
    const first = renderGrid({ storage });
    expect(titlesOnScreen().slice(0, 3)).toEqual(["Session", "Due next", "Flow"]);
    first.unmount();
    renderGrid({ storage });
    expect(titlesOnScreen().slice(0, 3)).toEqual(["Session", "Due next", "Flow"]);
  });

  it("Reset layout restores the default, forgets the saved order and says so", () => {
    const storage = memoryStorage({ [KEY]: JSON.stringify(["session"]) });
    renderGrid({ storage });
    fireEvent.click(screen.getByRole("button", { name: "Reset layout" }));
    expect(titlesOnScreen()).toEqual(TITLES);
    expect(storage.getItem(KEY)).toBeNull();
    expect(screen.getByTestId("insights-status")).toHaveTextContent(
      "Layout reset to the default order.",
    );
  });

  it("works without storage", () => {
    renderGrid({ storage: null });
    expect(titlesOnScreen()).toEqual(DEFAULT_ORDER.map((_, i) => TITLES[i]));
  });
});

describe("widgets", () => {
  it("say each chart's numbers as text", () => {
    renderGrid();
    const flow = screen.getByRole("list", { name: "Tasks per column" });
    expect(
      within(flow)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      expect.stringContaining("To Do: 1 task"),
      expect.stringContaining("In Progress: 1 task"),
      expect.stringContaining("In Review: 0 tasks"),
      expect.stringContaining("Done: 1 task"),
    ]);
    expect(screen.getByTestId("completion-percent")).toHaveTextContent("33%");
    expect(screen.getByText("1 of 3 done")).toBeInTheDocument();
    expect(screen.getByText("2 open · 2 marked high or urgent")).toBeInTheDocument();
    const labels = screen.getByRole("list", { name: "Tasks per label" });
    expect(within(labels).getByText("Docs: 1 task")).toBeInTheDocument();
    expect(within(labels).getByText("No label: 2 tasks")).toBeInTheDocument();
    const mix = screen.getByRole("list", { name: "Open tasks by priority" });
    expect(within(mix).getByText("Urgent: 1 task")).toBeInTheDocument();
    expect(within(mix).getByText("Low: 0 tasks")).toBeInTheDocument();
  });

  it("Due next names urgency in words and opens the task", () => {
    const onOpenTask = vi.fn();
    renderGrid({ onOpenTask });
    const list = screen.getByRole("list", { name: "Open tasks by due date" });
    const rows = within(list).getAllByRole("button");
    expect(rows[0]).toHaveAccessibleName(/^Dec 5, Write the notes, To Do, overdue, PB-\d+$/);
    expect(rows[1]).toHaveAccessibleName(/^Dec 9, Ship it, In Progress, due soon, PB-\d+$/);
    fireEvent.click(rows[1] as HTMLElement);
    expect(onOpenTask).toHaveBeenCalledWith("b");
  });

  it("has an empty state for each widget on an empty board", () => {
    renderGrid({ tasks: [] });
    expect(screen.getByText("No tasks yet. Each column’s count shows here.")).toBeInTheDocument();
    expect(screen.getByText("No tasks yet")).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "By label" })).getByText("No tasks yet."),
    ).toBeInTheDocument();
    expect(screen.getByText("No open tasks have a due date.")).toBeInTheDocument();
    expect(screen.getByText("No open tasks.")).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Session" })).getByText("Tasks on this board"),
    ).toBeInTheDocument();
  });

  it("Session shows no identifiers", () => {
    renderGrid();
    const session = screen.getByRole("region", { name: "Session" });
    expect(session).not.toHaveTextContent("guest-1");
    expect(within(session).getByText("Guest session active")).toBeInTheDocument();
    expect(
      within(session).getByText("Your board is private to this browser session"),
    ).toBeInTheDocument();
  });

  it("Session says what is so about saving", () => {
    const session = () => screen.getByRole("region", { name: "Session" });
    const first = renderGrid();
    expect(session()).toHaveTextContent("Changes are saved as you make them");
    first.unmount();
    const second = renderGrid({ session: { hasUnsavedChanges: true } });
    expect(session()).toHaveTextContent("Saving your latest changes");
    second.unmount();
    const third = renderGrid({ session: { isOnline: false, hasUnsavedChanges: true } });
    expect(session()).toHaveTextContent(
      "Offline: changes will be sent when the connection returns",
    );
    expect(session()).not.toHaveTextContent("saved as you make them");
    third.unmount();
    renderGrid({ session: { active: false } });
    expect(session()).toHaveTextContent("No guest session in this browser");
    expect(session()).not.toHaveTextContent("Guest session active");
    expect(session()).not.toHaveTextContent("Changes are saved");
  });

  it("Session shows when it started, exactly for screen readers", () => {
    renderGrid({ session: { startedAt: "2026-12-07T09:00:00Z" } });
    const session = screen.getByRole("region", { name: "Session" });
    expect(within(session).getByText("Guest session active")).toBeInTheDocument();
    expect(session.querySelector("time")).toHaveAttribute("dateTime", "2026-12-07T09:00:00Z");
  });
});
