import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TaskDrawer } from "../../src/features/task/components/TaskDrawer";
import { makeTask } from "./helpers/tasks";

const base = () => ({
  onClose: vi.fn(),
  onTitleCommit: vi.fn(),
  onStatusChange: vi.fn(),
  onPriorityChange: vi.fn(),
  onDueDateChange: vi.fn(),
  onDescriptionCommit: vi.fn(),
  onDelete: vi.fn(),
});

describe("TaskDrawer subtasks, comments and activity", () => {
  it("leaves the three sections out until the page passes their data", async () => {
    render(<TaskDrawer task={makeTask({})} selectTitleOnOpen={false} status="idle" {...base()} />);
    await screen.findByRole("dialog");
    expect(screen.queryByRole("region", { name: "Subtasks" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Comments" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Activity" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Comment" })).toBeNull();
  });

  it("orders Description, Subtasks, Comments, Activity, with the composer pinned below", async () => {
    const onCommentSend = vi.fn();
    const onSubtaskAdd = vi.fn();
    render(
      <TaskDrawer
        task={makeTask({})}
        selectTitleOnOpen={false}
        status="idle"
        {...base()}
        subtasks={[]}
        onSubtaskAdd={onSubtaskAdd}
        comments={[]}
        onCommentSend={onCommentSend}
        activity={[]}
      />,
    );
    const dialog = await screen.findByRole("dialog");
    const sections = dialog.querySelector("[data-slot=sections]") as HTMLElement;
    const names = within(sections)
      .getAllByRole("heading")
      .map((heading) => heading.textContent);
    expect(names).toEqual(["Subtasks", "Comments", "Activity"]);

    const composer = dialog.querySelector("[data-slot=composer]") as HTMLElement;
    expect(sections.contains(composer)).toBe(false);
    const field = within(composer).getByRole("textbox", { name: "Comment" });
    fireEvent.change(field, { target: { value: "Hello" } });
    fireEvent.keyDown(field, { key: "Enter", ctrlKey: true });
    expect(onCommentSend).toHaveBeenCalledWith("Hello");

    const add = within(sections).getByRole("textbox", { name: "New subtask" });
    fireEvent.change(add, { target: { value: "First step" } });
    fireEvent.submit(add.closest("form") as HTMLFormElement);
    expect(onSubtaskAdd).toHaveBeenCalledWith("First step");
  });

  it("reorders subtasks by keyboard inside the drawer, and Escape cancels only the reorder", () => {
    const onSubtaskMove = vi.fn();
    const handlers = base();
    const at = "2026-12-01T00:00:00Z";
    const sub = (id: string, title: string, position: number) => ({
      id,
      title,
      position,
      is_done: false,
      task_id: "t1",
      user_id: "guest-1",
      created_at: at,
    });
    render(
      <TaskDrawer
        task={makeTask({})}
        selectTitleOnOpen={false}
        status="idle"
        {...handlers}
        subtasks={[sub("a", "One", 1000), sub("b", "Two", 2000)]}
        onSubtaskMove={onSubtaskMove}
      />,
    );
    const grip = screen.getByRole("button", { name: "Reorder Two" });
    grip.focus();
    fireEvent.keyDown(grip, { key: " ", code: "Space" });
    fireEvent.keyDown(document.activeElement ?? grip, { key: "Escape", code: "Escape" });
    expect(handlers.onClose).not.toHaveBeenCalled();
    expect(onSubtaskMove).not.toHaveBeenCalled();

    fireEvent.keyDown(grip, { key: " ", code: "Space" });
    fireEvent.keyDown(document.activeElement ?? grip, { key: "ArrowUp", code: "ArrowUp" });
    fireEvent.keyDown(document.activeElement ?? grip, { key: " ", code: "Space" });
    expect(onSubtaskMove).toHaveBeenCalledTimes(1);
    const [id, position] = onSubtaskMove.mock.calls[0] as [string, number];
    expect(id).toBe("b");
    expect(position).toBeLessThan(1000);
    expect(screen.getByRole("button", { name: "Reorder Two" })).toHaveFocus();
  });
});
