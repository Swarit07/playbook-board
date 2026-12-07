import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Subtasks } from "../../src/features/task/components/Subtasks";
import type { Subtask } from "../../src/features/task/types";

let nextId = 0;
const sub = (title: string, position: number, is_done = false): Subtask => {
  nextId += 1;
  return {
    id: `s${String(nextId)}`,
    task_id: "t1",
    user_id: "guest-1",
    title,
    is_done,
    position,
    created_at: "2026-12-01T00:00:00Z",
  };
};

const handlers = () => ({
  onAdd: vi.fn(),
  onToggle: vi.fn(),
  onRename: vi.fn(),
  onRemove: vi.fn(),
  onMove: vi.fn(),
});

function renderSubtasks(subtasks: Subtask[]) {
  const calls = handlers();
  const view = render(<Subtasks subtasks={subtasks} {...calls} />);
  const rerender = (next: Subtask[]) => {
    view.rerender(<Subtasks subtasks={next} {...calls} />);
  };
  return { ...calls, rerender };
}

/** dnd kit listens for the next key one tick after a lift. */
async function afterLift() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const key = (target: Element, code: string) => {
  fireEvent.keyDown(target, { key: code === "Space" ? " " : code, code });
};

const outline = sub("Outline", 2000, true);
const record = sub("Record", 1000);
const edit = sub("Edit", 3000);
const three = () => [outline, record, edit];
const announcer = () =>
  within(screen.getByRole("region", { name: "Subtasks" })).getByTestId("subtask-announcer");
const addField = () => screen.getByRole("textbox", { name: "New subtask" });

describe("Subtasks", () => {
  it("lists subtasks in position order with progress as text", () => {
    renderSubtasks(three());
    const section = screen.getByRole("region", { name: "Subtasks" });
    const boxes = within(section).getAllByRole("checkbox");
    expect(
      boxes.map((box) => box.getAttribute("aria-label") ?? box.closest("label")?.textContent),
    ).toEqual(["Record", "Outline", "Edit"]);
    const bar = within(section).getByRole("progressbar", { name: "Subtasks done" });
    expect(bar).toHaveAttribute("aria-valuetext", "1 of 3 done");
    expect(bar).toHaveAttribute("aria-valuenow", "1");
    expect(bar).toHaveAttribute("aria-valuemax", "3");
    expect(section).toHaveTextContent("1/3");
  });

  it("says so when there are none, without a progress bar", () => {
    renderSubtasks([]);
    expect(screen.getByText("No subtasks yet.")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(addField()).toBeInTheDocument();
  });

  it("adds a trimmed title with Enter, once, and clears the field", () => {
    const { onAdd } = renderSubtasks([]);
    fireEvent.change(addField(), { target: { value: "  Draft  " } });
    fireEvent.submit(addField().closest("form") as HTMLFormElement);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith("Draft");
    expect(addField()).toHaveValue("");
    fireEvent.change(addField(), { target: { value: "   " } });
    fireEvent.submit(addField().closest("form") as HTMLFormElement);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("refuses a title over 200 characters, with the error on the field", () => {
    const { onAdd } = renderSubtasks([]);
    const long = "x".repeat(201);
    fireEvent.change(addField(), { target: { value: long } });
    fireEvent.submit(addField().closest("form") as HTMLFormElement);
    expect(onAdd).not.toHaveBeenCalled();
    expect(addField()).toHaveValue(long);
    expect(addField()).toHaveAccessibleDescription("Use 200 characters or fewer.");
  });

  it("checks and unchecks", () => {
    const { onToggle } = renderSubtasks(three());
    fireEvent.click(screen.getByRole("checkbox", { name: "Record" }));
    expect(onToggle).toHaveBeenCalledWith(record.id, true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Outline" }));
    expect(onToggle).toHaveBeenLastCalledWith(outline.id, false);
    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it("renames in place and returns focus to Rename", () => {
    const { onRename } = renderSubtasks(three());
    fireEvent.click(screen.getByRole("button", { name: "Rename Record" }));
    const field = screen.getByRole("textbox", { name: "Rename Record" });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: " Record intro " } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    expect(onRename).toHaveBeenCalledWith(record.id, "Record intro");
    expect(screen.getByRole("button", { name: "Rename Record" })).toHaveFocus();
  });

  it("removes and moves focus to the next subtask, then to the add field", () => {
    const { onRemove, rerender } = renderSubtasks(three());
    fireEvent.click(screen.getByRole("button", { name: "Remove Outline" }));
    expect(onRemove).toHaveBeenCalledWith(outline.id);
    rerender([record, edit]);
    expect(screen.getByRole("button", { name: "Remove Edit" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Remove Edit" }));
    rerender([record]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Record" }));
    rerender([]);
    expect(addField()).toHaveFocus();
  });

  it("reorders by keyboard to a position strictly between the new neighbors", async () => {
    const { onMove } = renderSubtasks(three());
    const handle = screen.getByRole("button", { name: "Reorder Record" });
    handle.focus();
    key(handle, "Space");
    await afterLift();
    key(document.activeElement ?? handle, "ArrowDown");
    key(document.activeElement ?? handle, "Space");
    await afterLift();
    expect(onMove).toHaveBeenCalledTimes(1);
    const [id, position] = onMove.mock.calls[0] as [string, number];
    expect(id).toBe(record.id);
    expect(position).toBeGreaterThan(outline.position);
    expect(position).toBeLessThan(edit.position);
  });

  it("announces moves by title and cancels with Escape", async () => {
    const { onMove } = renderSubtasks(three());
    const handle = screen.getByRole("button", { name: "Reorder Edit" });
    handle.focus();
    key(handle, "Space");
    await afterLift();
    expect(announcer()).toHaveTextContent("Picked up Edit, position 3 of 3.");
    key(document.activeElement ?? handle, "ArrowUp");
    expect(announcer()).toHaveTextContent("Edit, position 2 of 3.");
    key(document.activeElement ?? handle, "Escape");
    await afterLift();
    expect(onMove).not.toHaveBeenCalled();
    expect(announcer()).toHaveTextContent("Edit is back at position 3 of 3.");
  });
});
