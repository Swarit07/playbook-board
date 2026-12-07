import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Board, type TaskStatus } from "../../src/features/board/components/Board";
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

  describe("when the move reaches the tasks later, as with real data", () => {
    /** The board's tasks, changed only when the test says so: onMove changes nothing at once. */
    function DelayedHarness({ moving, onMove }: { moving: Task; onMove?: () => void }) {
      const [tasks, setTasks] = useState([moving]);
      harness.setTasks = setTasks;
      return (
        <Board
          tasks={tasks}
          isPending={false}
          onCreate={noop}
          onOpen={noop}
          onMove={(id, status, position) => {
            onMove?.();
            harness.pending = () => {
              setTasks((all) => all.map((t) => (t.id === id ? { ...t, status, position } : t)));
            };
          }}
        />
      );
    }
    const harness: {
      setTasks: (update: (all: Task[]) => Task[]) => void;
      pending: () => void;
    } = { setTasks: noop, pending: noop };

    function pressRight(title: string, to: string) {
      const right = screen.getByRole("button", { name: `Move ${title} right to ${to}` });
      right.focus();
      fireEvent.click(right);
    }

    it("follows the card once it arrives in the next column", () => {
      const moving = task({ title: "Later", status: "todo" });
      render(<DelayedHarness moving={moving} />);

      pressRight("Later", "In Progress");
      expect(cardTitles("To Do")).toEqual(["Later"]);
      act(() => {
        harness.pending();
      });

      expect(cardTitles("In Progress")).toEqual(["Later"]);
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Move Later right to In Review" }),
      );
    });

    it("keeps focus on the card in its own column when the move never arrives", () => {
      const moving = task({ title: "Stays", status: "todo" });
      render(<DelayedHarness moving={moving} />);

      pressRight("Stays", "In Progress");

      expect(cardTitles("To Do")).toEqual(["Stays"]);
      const card = screen.getByRole("article", { name: "Stays" });
      expect(card).toContainElement(document.activeElement as HTMLElement);
    });

    it("brings focus back with the card when the move is rolled back", () => {
      const moving = task({ title: "Rolled back", status: "todo" });
      render(<DelayedHarness moving={moving} />);

      pressRight("Rolled back", "In Progress");
      act(() => {
        harness.pending();
      });
      expect(cardTitles("In Progress")).toEqual(["Rolled back"]);
      act(() => {
        harness.setTasks(() => [moving]);
      });

      expect(cardTitles("To Do")).toEqual(["Rolled back"]);
      expect(screen.getByRole("article", { name: "Rolled back" })).toContainElement(
        document.activeElement as HTMLElement,
      );
    });

    it("does not take focus back after a click elsewhere on the page", () => {
      const moving = task({ title: "Clicked away", status: "todo" });
      render(<DelayedHarness moving={moving} />);

      pressRight("Clicked away", "In Progress");
      fireEvent.pointerDown(document.body);
      (document.activeElement as HTMLElement).blur();
      act(() => {
        harness.pending();
      });

      expect(document.activeElement).toBe(document.body);
    });

    it("does not take focus back once the person has moved on", () => {
      const moving = task({ title: "Left alone", status: "todo" });
      render(
        <>
          <DelayedHarness moving={moving} />
          <button type="button">Elsewhere</button>
        </>,
      );

      pressRight("Left alone", "In Progress");
      screen.getByRole("button", { name: "Elsewhere" }).focus();
      act(() => {
        harness.pending();
      });

      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Elsewhere" }));
    });

    it("does not take focus back after focus left the card, even once it falls to the page", () => {
      const moving = task({ title: "Toast pressed", status: "todo" });
      render(<DelayedHarness moving={moving} />);
      const dismiss = document.body.appendChild(document.createElement("button"));
      dismiss.textContent = "Dismiss";

      pressRight("Toast pressed", "In Progress");
      // Like a toast's Dismiss reached by keyboard: focused, then gone, before any re-render.
      dismiss.focus();
      dismiss.remove();
      expect(document.activeElement).toBe(document.body);
      act(() => {
        harness.pending();
      });

      expect(document.activeElement).toBe(document.body);
    });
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
});
