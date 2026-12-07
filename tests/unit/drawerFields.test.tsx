import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "../../src/features/board/data/types";
import { TaskDrawer } from "../../src/features/task/components/TaskDrawer";
import { makeTask } from "./helpers/tasks";

const callbacks = () => ({
  onClose: vi.fn(),
  onTitleCommit: vi.fn(),
  onStatusChange: vi.fn(),
  onPriorityChange: vi.fn(),
  onDueDateChange: vi.fn(),
  onDescriptionCommit: vi.fn(),
  onDelete: vi.fn(),
});

function renderDrawer(task: Task) {
  const handlers = callbacks();
  render(<TaskDrawer task={task} selectTitleOnOpen={false} status="idle" {...handlers} />);
  return handlers;
}

async function settled() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const key = (target: Element, code: string) => {
  fireEvent.keyDown(target, { key: code, code });
};

beforeEach(() => {
  // Only the clock is fixed; timers stay real so the popups behave as in a browser.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 7, 23, 30)); // late evening, local time
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Status menu", () => {
  it("shows the current status by name and lists all four, the current one checked", async () => {
    renderDrawer(makeTask({ status: "in_progress" }));
    const trigger = await screen.findByRole("button", { name: "Status: In Progress" });
    fireEvent.click(trigger);
    const menu = await screen.findByRole("menu", { name: "Status" });
    const items = within(menu).getAllByRole("menuitemradio");
    expect(items.map((item) => item.textContent)).toEqual([
      "To Do",
      "In Progress",
      "In Review",
      "Done",
    ]);
    expect(within(menu).getByRole("menuitemradio", { name: "In Progress" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("works by keyboard alone and reports the new status once", async () => {
    const { onStatusChange } = renderDrawer(makeTask({ status: "todo" }));
    const trigger = await screen.findByRole("button", { name: "Status: To Do" });
    trigger.focus();
    key(trigger, "ArrowDown");
    const menu = await screen.findByRole("menu");
    await waitFor(() => {
      expect(menu.contains(document.activeElement)).toBe(true);
    });
    key(document.activeElement ?? menu, "ArrowDown");
    key(document.activeElement ?? menu, "ArrowDown");
    key(document.activeElement ?? menu, "Enter");
    await waitFor(() => {
      expect(onStatusChange).toHaveBeenCalledWith("in_review");
    });
    expect(onStatusChange).toHaveBeenCalledTimes(1);
  });

  it("does not report choosing the current status", async () => {
    const { onStatusChange } = renderDrawer(makeTask({ status: "done" }));
    fireEvent.click(await screen.findByRole("button", { name: "Status: Done" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Done" }));
    await settled();
    expect(onStatusChange).not.toHaveBeenCalled();
  });
});

describe("Priority", () => {
  it("is a radio group with Medium for the stored normal", async () => {
    renderDrawer(makeTask({ priority: "normal" }));
    const group = await screen.findByRole("radiogroup", { name: "Priority" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((radio) => radio.textContent)).toEqual(["Low", "Medium", "High", "Urgent"]);
    expect(within(group).getByRole("radio", { name: "Medium" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("reports a new priority once and ignores the current one", async () => {
    const { onPriorityChange } = renderDrawer(makeTask({ priority: "low" }));
    const group = await screen.findByRole("radiogroup", { name: "Priority" });
    fireEvent.click(within(group).getByRole("radio", { name: "Low" }));
    expect(onPriorityChange).not.toHaveBeenCalled();
    fireEvent.click(within(group).getByRole("radio", { name: "Urgent" }));
    expect(onPriorityChange).toHaveBeenCalledTimes(1);
    expect(onPriorityChange).toHaveBeenCalledWith("urgent");
  });

  it("moves with the arrow keys", async () => {
    const { onPriorityChange } = renderDrawer(makeTask({ priority: "normal" }));
    const group = await screen.findByRole("radiogroup", { name: "Priority" });
    const medium = within(group).getByRole("radio", { name: "Medium" });
    medium.focus();
    key(medium, "ArrowRight");
    await waitFor(() => {
      expect(onPriorityChange).toHaveBeenCalledWith("high");
    });
  });
});

describe("Due date", () => {
  async function openCalendar(name: RegExp) {
    const trigger = await screen.findByRole("button", { name });
    fireEvent.click(trigger);
    const grid = await screen.findByRole("grid");
    await settled();
    return { trigger, grid };
  }

  it("offers to add a date when there is none, opening on today", async () => {
    renderDrawer(makeTask({ due_date: null }));
    const { grid } = await openCalendar(/^Due date: none/);
    expect(screen.getByText("December 2026")).toBeInTheDocument();
    const today = within(grid).getByRole("button", { name: /December 7, 2026/ });
    expect(today).toHaveAttribute("aria-current", "date");
    expect(today).toHaveFocus();
  });

  it("picks a day as a calendar date, closes and returns focus to the trigger", async () => {
    const { onDueDateChange } = renderDrawer(makeTask({ due_date: null }));
    const { trigger, grid } = await openCalendar(/^Due date: none/);
    fireEvent.click(within(grid).getByRole("button", { name: /December 9, 2026/ }));
    expect(onDueDateChange).toHaveBeenCalledTimes(1);
    expect(onDueDateChange).toHaveBeenCalledWith("2026-12-09");
    await waitFor(() => {
      expect(screen.queryByRole("grid")).toBeNull();
    });
    await settled();
    expect(trigger).toHaveFocus();
  });

  it("moves by day and week with the arrow keys and turns the month at its end", async () => {
    const { onDueDateChange } = renderDrawer(makeTask({ due_date: "2026-12-28" }));
    const { grid } = await openCalendar(/^Due date:/);
    const selected = within(grid).getByRole("button", { name: /December 28, 2026/ });
    expect(selected).toHaveFocus();
    expect(selected.closest("[role=gridcell]")).toHaveAttribute("aria-selected", "true");

    key(selected, "ArrowRight");
    expect(document.activeElement).toHaveAccessibleName(/December 29, 2026/);
    key(document.activeElement ?? grid, "ArrowDown");
    expect(document.activeElement).toHaveAccessibleName(/January 5, 2027/);
    expect(screen.getByText("January 2027")).toBeInTheDocument();
    key(document.activeElement ?? grid, "ArrowLeft");
    key(document.activeElement ?? grid, "ArrowUp");
    expect(document.activeElement).toHaveAccessibleName(/December 28, 2026/);
    expect(onDueDateChange).not.toHaveBeenCalled();
  });

  it("changes month with the previous and next buttons", async () => {
    renderDrawer(makeTask({ due_date: null }));
    await openCalendar(/^Due date: none/);
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByText("January 2027")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(screen.getByText("November 2026")).toBeInTheDocument();
  });

  it("Escape closes the calendar and returns focus to the trigger", async () => {
    const { onClose } = renderDrawer(makeTask({ due_date: null }));
    const { trigger, grid } = await openCalendar(/^Due date: none/);
    key(within(grid).getByRole("button", { name: /December 7, 2026/ }), "Escape");
    await waitFor(() => {
      expect(screen.queryByRole("grid")).toBeNull();
    });
    await settled();
    expect(trigger).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("clears the date", async () => {
    const { onDueDateChange } = renderDrawer(makeTask({ due_date: "2026-12-20" }));
    await openCalendar(/^Due date:/);
    fireEvent.click(screen.getByRole("button", { name: "Clear date" }));
    expect(onDueDateChange).toHaveBeenCalledTimes(1);
    expect(onDueDateChange).toHaveBeenCalledWith(null);
  });

  it("does not report picking the date it already has", async () => {
    const { onDueDateChange } = renderDrawer(makeTask({ due_date: "2026-12-20" }));
    const { grid } = await openCalendar(/^Due date:/);
    fireEvent.click(within(grid).getByRole("button", { name: /December 20, 2026/ }));
    expect(onDueDateChange).not.toHaveBeenCalled();
  });

  it("shows urgency on the trigger in words", async () => {
    renderDrawer(makeTask({ due_date: "2026-12-05", status: "todo" }));
    expect(await screen.findByRole("button", { name: /^Due date: .*Overdue/ })).toBeInTheDocument();
  });
});

describe("Description", () => {
  const field = () => screen.getByRole("textbox", { name: "Description" });

  it("has a placeholder and does not commit when unchanged", async () => {
    const { onDescriptionCommit } = renderDrawer(makeTask({ description: "Notes" }));
    await screen.findByRole("dialog");
    expect(field()).toHaveAttribute("placeholder");
    fireEvent.blur(field());
    expect(onDescriptionCommit).not.toHaveBeenCalled();
  });

  it("commits changed text once on blur", async () => {
    const { onDescriptionCommit } = renderDrawer(makeTask({ description: null }));
    await screen.findByRole("dialog");
    fireEvent.change(field(), { target: { value: "Line one\nLine two" } });
    fireEvent.blur(field());
    fireEvent.blur(field());
    expect(onDescriptionCommit).toHaveBeenCalledTimes(1);
    expect(onDescriptionCommit).toHaveBeenCalledWith("Line one\nLine two");
  });

  it("turns an emptied description into null", async () => {
    const { onDescriptionCommit } = renderDrawer(makeTask({ description: "Old" }));
    await screen.findByRole("dialog");
    fireEvent.change(field(), { target: { value: "   " } });
    fireEvent.blur(field());
    expect(onDescriptionCommit).toHaveBeenCalledWith(null);
  });

  it("does not commit whitespace into an empty description", async () => {
    const { onDescriptionCommit } = renderDrawer(makeTask({ description: null }));
    await screen.findByRole("dialog");
    fireEvent.change(field(), { target: { value: "  " } });
    fireEvent.blur(field());
    expect(onDescriptionCommit).not.toHaveBeenCalled();
  });
});

describe("Save indication", () => {
  it("stays a single live region for the whole drawer", async () => {
    renderDrawer(makeTask({}));
    await screen.findByRole("dialog");
    expect(screen.getAllByTestId("drawer-save-status")).toHaveLength(1);
  });
});
