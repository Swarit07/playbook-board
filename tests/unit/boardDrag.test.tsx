import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Board, type Task, type TaskStatus } from "../../src/features/board/components/Board";
import { makeTask } from "./helpers/tasks";

beforeAll(() => {
  // jsdom has no layout: the keyboard sensor scrolls the lifted card into view.
  Element.prototype.scrollIntoView = vi.fn();
});

type OnMove = (id: string, status: TaskStatus, position: number) => void;

/** A board whose parent applies each move, as the real page does. */
function renderStateful(initial: Task[], onMove: OnMove) {
  function Harness() {
    const [tasks, setTasks] = useState(initial);
    return (
      <Board
        tasks={tasks}
        isPending={false}
        onCreate={() => undefined}
        onOpen={() => undefined}
        onMove={(id, status, position) => {
          onMove(id, status, position);
          setTasks((all) => all.map((t) => (t.id === id ? { ...t, status, position } : t)));
        }}
      />
    );
  }
  return render(<Harness />);
}

const handle = (title: string) => screen.getByRole("button", { name: title });
const column = (name: string) => screen.getByRole("region", { name: new RegExp(`^${name},`) });
const titlesIn = (name: string) =>
  within(column(name))
    .queryAllByRole("article")
    .map((card) => within(card).getByRole("heading", { level: 3 }).textContent);
const liveText = () =>
  screen
    .getAllByRole("status")
    .map((region) => region.textContent)
    .join(" ");

/** The keyboard sensor listens on the document from the next tick after the lift. */
async function key(code: string, target: Element | Document = document) {
  await act(async () => {
    fireEvent.keyDown(target, { code, key: code === "Space" ? " " : code });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function lift(title: string) {
  const button = handle(title);
  button.focus();
  await key("Space", button);
}

describe("keyboard drag", () => {
  it("carries a card across all four columns and drops it at the bottom of Done", async () => {
    const onMove = vi.fn<OnMove>();
    renderStateful(
      [
        makeTask({ id: "m", title: "Mover", status: "todo", position: 1000 }),
        makeTask({ status: "done", position: 1000 }),
        makeTask({ status: "done", position: 2000 }),
      ],
      onMove,
    );

    await lift("Mover");
    expect(liveText()).toContain("Picked up Mover. To Do, position 1 of 1.");
    await key("ArrowRight");
    expect(liveText()).toContain("Mover: In Progress, position 1 of 1.");
    await key("ArrowRight");
    await key("ArrowRight");
    expect(liveText()).toContain("Mover: Done, position 1 of 3.");
    await key("ArrowDown");
    await key("ArrowDown");
    expect(liveText()).toContain("Mover: Done, position 3 of 3.");
    await key("Space");

    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenCalledWith("m", "done", 3000);
    expect(titlesIn("Done").at(-1)).toBe("Mover");
    expect(liveText()).toContain("Moved Mover to Done, position 3 of 3");
  });

  it("reorders within a column to a position strictly between the neighbors", async () => {
    const onMove = vi.fn<OnMove>();
    renderStateful(
      [
        makeTask({ title: "One", status: "in_review", position: 1000 }),
        makeTask({ title: "Two", status: "in_review", position: 2000 }),
        makeTask({ id: "three", title: "Three", status: "in_review", position: 3000 }),
      ],
      onMove,
    );

    await lift("Three");
    await key("ArrowUp");
    expect(liveText()).toContain("Three: In Review, position 2 of 3.");
    await key("Space");

    expect(onMove).toHaveBeenCalledTimes(1);
    const [id, status, position] = onMove.mock.calls[0] ?? [];
    expect(id).toBe("three");
    expect(status).toBe("in_review");
    expect(position).toBeGreaterThan(1000);
    expect(position).toBeLessThan(2000);
    expect(titlesIn("In Review")).toEqual(["One", "Three", "Two"]);
  });

  it("moves into the middle of another column, between its neighbors", async () => {
    const onMove = vi.fn<OnMove>();
    renderStateful(
      [
        makeTask({ title: "Top", status: "todo", position: 1000 }),
        makeTask({ id: "mid", title: "Second", status: "todo", position: 2000 }),
        makeTask({ title: "A", status: "in_progress", position: 100 }),
        makeTask({ title: "B", status: "in_progress", position: 200 }),
      ],
      onMove,
    );

    await lift("Second");
    await key("ArrowRight");
    expect(liveText()).toContain("Second: In Progress, position 2 of 3.");
    await key("Space");

    expect(onMove).toHaveBeenCalledWith("mid", "in_progress", 150);
  });

  it("Escape cancels: nothing is called and the card is back where it was", async () => {
    const onMove = vi.fn<OnMove>();
    renderStateful(
      [
        makeTask({ title: "Stay", status: "todo", position: 1000 }),
        makeTask({ title: "Other", status: "todo", position: 2000 }),
      ],
      onMove,
    );

    await lift("Stay");
    await key("ArrowRight");
    await key("ArrowDown");
    await key("Escape");

    expect(onMove).not.toHaveBeenCalled();
    expect(titlesIn("To Do")).toEqual(["Stay", "Other"]);
    expect(titlesIn("In Progress")).toEqual([]);
    expect(liveText()).toContain("Cancelled. Stay is back in To Do, position 1 of 2.");
  });

  it("dropping where it started calls nothing", async () => {
    const onMove = vi.fn<OnMove>();
    renderStateful([makeTask({ title: "Still", status: "todo" })], onMove);

    await lift("Still");
    await key("ArrowRight");
    await key("ArrowLeft");
    await key("Space");

    expect(onMove).not.toHaveBeenCalled();
    expect(liveText()).toContain("Dropped Still back in To Do, position 1 of 1");
  });

  it("keeps focus on the moved card after the drop", async () => {
    renderStateful([makeTask({ title: "Focus", status: "todo" })], vi.fn<OnMove>());

    await lift("Focus");
    await key("ArrowRight");
    await key("Space");
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });

    expect(document.activeElement).toBe(
      within(column("In Progress")).getByRole("button", { name: "Focus" }),
    );
  });

  it("describes the keyboard path once, not in every card's name", () => {
    renderStateful(
      [makeTask({ title: "First", status: "todo" }), makeTask({ title: "Second", status: "todo" })],
      vi.fn<OnMove>(),
    );
    const first = handle("First");
    const second = handle("Second");
    const describedBy = first.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(second.getAttribute("aria-describedby")).toBe(describedBy);
    expect(document.getElementById(describedBy ?? "")?.textContent).toMatch(/Space/);
    expect(screen.getAllByText(/arrow keys/)).toHaveLength(1);
  });
});
