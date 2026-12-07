import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TaskCard } from "../../src/features/board/components/TaskCard";
import { makeMember } from "./helpers/people";
import { makeTask } from "./helpers/tasks";

const base = {
  previous: null,
  next: null,
  done: false,
  onMove: () => undefined,
  onOpen: () => undefined,
};

describe("TaskCard subtask count", () => {
  it("shows 3/5 after the due date and before the avatars, said in words", () => {
    render(
      <TaskCard
        {...base}
        task={makeTask({ due_date: "2099-06-01" })}
        subtaskCount={{ done: 3, total: 5 }}
        assignees={[makeMember({ name: "Ada One" })]}
      />,
    );
    const count = screen.getByText("3/5");
    expect(count).toHaveAttribute("aria-hidden", "true");
    const row = count.closest("[data-slot=meta]") as HTMLElement;
    expect(within(row).getByText("3 of 5 subtasks done")).toHaveClass("sr-only");
    const order = [...row.children].map((child) => child.textContent);
    const at = (text: string) => order.findIndex((value) => value.includes(text));
    expect(at("3/5")).toBeGreaterThan(at("Jun 1"));
    expect(at("3/5")).toBeLessThan(at("AO"));
  });

  it("shows nothing for no subtasks or a total of zero", () => {
    const { rerender } = render(<TaskCard {...base} task={makeTask({})} subtaskCount={null} />);
    expect(screen.queryByText(/subtasks done/)).toBeNull();
    rerender(<TaskCard {...base} task={makeTask({})} subtaskCount={{ done: 0, total: 0 }} />);
    expect(screen.queryByText(/subtasks done/)).toBeNull();
  });
});
