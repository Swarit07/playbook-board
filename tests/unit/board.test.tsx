import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Board, type TaskStatus } from "../../src/features/board/components/Board";
import { hasTaskKey } from "../../src/features/board/components/hasTaskKey";
import type { Task } from "../../src/features/board/components/statuses";

let nextId = 0;

function task(overrides: Partial<Task>): Task {
  nextId += 1;
  return {
    id: `t${String(nextId)}`,
    number: nextId,
    title: `Task ${String(nextId)}`,
    status: "todo",
    priority: "normal",
    position: nextId * 1000,
    description: null,
    due_date: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    user_id: "guest-1",
    ...overrides,
  };
}

const noop = () => undefined;

function renderBoard(tasks: Task[], props: Partial<Parameters<typeof Board>[0]> = {}) {
  return render(
    <Board
      tasks={tasks}
      isPending={false}
      onCreate={noop}
      onMove={noop}
      onOpen={noop}
      {...props}
    />,
  );
}

const column = (name: string) => screen.getByRole("region", { name: new RegExp(`^${name},`) });
const cardTitles = (name: string) =>
  within(column(name))
    .queryAllByRole("article")
    .map((card) => within(card).getByRole("heading", { level: 3 }).textContent);

describe("Board", () => {
  it("shows the four columns in order, To Do first", () => {
    renderBoard([]);
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["To Do", "In Progress", "In Review", "Done"]);
  });

  it("groups tasks by status and orders each column by position", () => {
    renderBoard([
      task({ title: "Late", status: "in_review", position: 3000 }),
      task({ title: "Early", status: "in_review", position: 500 }),
      task({ title: "Middle", status: "in_review", position: 1500.5 }),
      task({ title: "Shipped", status: "done" }),
    ]);
    expect(cardTitles("In Review")).toEqual(["Early", "Middle", "Late"]);
    expect(cardTitles("Done")).toEqual(["Shipped"]);
    expect(cardTitles("To Do")).toEqual([]);
  });

  it("names each column with its count and shows the count", () => {
    renderBoard([task({ status: "in_progress" }), task({ status: "in_progress" })]);
    expect(screen.getByRole("region", { name: "In Progress, 2 tasks" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Done, 0 tasks" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "To Do, 0 tasks" })).toBeInTheDocument();
    expect(within(column("In Progress")).getByText("2")).toBeInTheDocument();
  });

  it("says a column is one task, not one tasks", () => {
    renderBoard([task({ status: "done" })]);
    expect(screen.getByRole("region", { name: "Done, 1 task" })).toBeInTheDocument();
  });

  it("shows the empty text only in empty columns", () => {
    renderBoard([task({ status: "todo" })]);
    expect(within(column("To Do")).queryByText(/Nothing here yet/)).toBeNull();
    expect(within(column("Done")).getByText(/Nothing here yet/)).toHaveTextContent(
      "Nothing here yet. Drag a card in or press +.",
    );
  });

  it("calls onCreate with the column's status from its + button", () => {
    const onCreate = vi.fn();
    renderBoard([], { onCreate });
    fireEvent.click(screen.getByRole("button", { name: "Add task to In Review" }));
    expect(onCreate).toHaveBeenCalledWith("in_review");
  });

  it("calls onOpen when a card's title is activated", () => {
    const onOpen = vi.fn();
    const card = task({ title: "Open me" });
    renderBoard([card], { onOpen });
    fireEvent.click(screen.getByRole("button", { name: "Open me" }));
    expect(onOpen).toHaveBeenCalledWith(card.id);
  });

  it("hides the arrow that has nowhere to go at the first and last column", () => {
    renderBoard([
      task({ title: "First", status: "todo" }),
      task({ title: "Middle", status: "in_progress" }),
      task({ title: "Last", status: "done" }),
    ]);
    expect(screen.queryByRole("button", { name: /^Move First left/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Move First right to In Progress" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Move Middle left to To Do" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Move Middle right to In Review" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move Last left to In Review" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Move Last right/ })).toBeNull();
  });

  it("moves a card to the bottom of the next column", () => {
    const onMove = vi.fn();
    const moving = task({ title: "Mover", status: "todo", position: 1000 });
    renderBoard(
      [
        moving,
        task({ status: "in_progress", position: 2000 }),
        task({ status: "in_progress", position: 7000 }),
      ],
      { onMove },
    );
    fireEvent.click(screen.getByRole("button", { name: "Move Mover right to In Progress" }));
    expect(onMove).toHaveBeenCalledTimes(1);
    const [id, status, position] = onMove.mock.calls[0] as [string, TaskStatus, number];
    expect(id).toBe(moving.id);
    expect(status).toBe("in_progress");
    expect(position).toBeGreaterThan(7000);
  });

  it("moves a card into an empty previous column", () => {
    const onMove = vi.fn();
    const moving = task({ title: "Back", status: "done" });
    renderBoard([moving], { onMove });
    fireEvent.click(screen.getByRole("button", { name: "Move Back left to In Review" }));
    expect(onMove).toHaveBeenCalledWith(moving.id, "in_review", expect.any(Number));
  });

  it("announces the move in a polite live region", () => {
    renderBoard([
      task({ title: "Write docs", status: "in_progress" }),
      task({ status: "in_review" }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Move Write docs right to In Review" }));
    // dnd kit adds a second, always empty, live region; the board's own one speaks.
    const spoken = screen.getAllByRole("status").map((region) => region.textContent);
    expect(spoken).toContain("Moved Write docs to In Review, position 2 of 2");
  });

  it("keeps focus on the moved card after it lands in the next column", () => {
    const moving = task({ title: "Focus me", status: "todo" });
    function Harness() {
      const [tasks, setTasks] = useState([moving]);
      return (
        <Board
          tasks={tasks}
          isPending={false}
          onCreate={noop}
          onOpen={noop}
          onMove={(id, status, position) => {
            setTasks((all) => all.map((t) => (t.id === id ? { ...t, status, position } : t)));
          }}
        />
      );
    }
    render(<Harness />);
    const right = screen.getByRole("button", { name: "Move Focus me right to In Progress" });
    right.focus();
    fireEvent.click(right);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Move Focus me right to In Review" }),
    );
  });

  it("shows the skeleton, not the columns, while pending", () => {
    renderBoard([task({ title: "Hidden" })], { isPending: true });
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.queryByText("Hidden")).toBeNull();
    const skeleton = screen.getByTestId("board-skeleton");
    expect(skeleton.querySelectorAll("[data-skeleton-column]")).toHaveLength(4);
    expect(skeleton.querySelectorAll("[data-skeleton-card]")).toHaveLength(12);
    expect(screen.getByRole("status", { name: "Loading tasks" })).toBeInTheDocument();
  });
});

describe("hasTaskKey", () => {
  it("is true only for a positive whole number", () => {
    expect(hasTaskKey(14)).toBe(true);
    expect(hasTaskKey(1)).toBe(true);
    expect(hasTaskKey(0)).toBe(false);
    expect(hasTaskKey(-3)).toBe(false);
    expect(hasTaskKey(1.5)).toBe(false);
    expect(hasTaskKey(null)).toBe(false);
    expect(hasTaskKey(undefined)).toBe(false);
  });
});

describe("TaskCard", () => {
  it("shows the task key, title and priority by name", () => {
    renderBoard([task({ number: 14, title: "Ship it", priority: "urgent" })]);
    const card = screen.getByRole("article", { name: "Ship it" });
    expect(within(card).getByText("PB-14")).toBeInTheDocument();
    expect(within(card).getByText("Urgent")).toBeInTheDocument();
  });

  it("shows stored normal priority as Medium", () => {
    renderBoard([task({ title: "Plain", priority: "normal" })]);
    expect(
      within(screen.getByRole("article", { name: "Plain" })).getByText("Medium"),
    ).toBeInTheDocument();
  });

  it("shows a quiet placeholder for an optimistic task, which arrives with number 0", () => {
    renderBoard([task({ title: "Just made", number: 0 })]);
    const card = screen.getByRole("article", { name: "Just made" });
    expect(card).not.toHaveTextContent(/PB-0/);
    expect(within(card).getByText("Key pending")).toBeInTheDocument();
  });

  it("shows a placeholder, not PB-undefined, for a row missing its number", () => {
    const partial = { ...task({ title: "Partial" }), number: undefined as unknown as number };
    renderBoard([partial]);
    const card = screen.getByRole("article", { name: "Partial" });
    expect(card).not.toHaveTextContent(/PB-undefined|PB-NaN/);
    expect(within(card).getByText("Key pending")).toBeInTheDocument();
  });
});
