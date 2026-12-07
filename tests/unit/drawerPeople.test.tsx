import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TaskDrawer } from "../../src/features/task/components/TaskDrawer";
import { makeLabel, makeMember } from "./helpers/people";
import { makeTask } from "./helpers/tasks";

async function settled() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const key = (target: Element, code: string) => {
  fireEvent.keyDown(target, { key: code, code });
};

const base = () => ({
  onClose: vi.fn(),
  onTitleCommit: vi.fn(),
  onStatusChange: vi.fn(),
  onPriorityChange: vi.fn(),
  onDueDateChange: vi.fn(),
  onDescriptionCommit: vi.fn(),
  onDelete: vi.fn(),
});

const ada = makeMember({ name: "Ada One" });
const bug = makeLabel({ name: "Bug" });

function renderWithPeople() {
  const handlers = {
    ...base(),
    onAssigneesChange: vi.fn(),
    onCreateMember: vi.fn(),
    onLabelsChange: vi.fn(),
    onCreateLabel: vi.fn(),
    onRenameLabel: vi.fn(),
    onRecolorLabel: vi.fn(),
    onDeleteLabel: vi.fn(),
  };
  render(
    <TaskDrawer
      task={makeTask({})}
      selectTitleOnOpen={false}
      status="idle"
      members={[ada]}
      assigneeIds={[ada.id]}
      labels={[bug]}
      labelIds={[]}
      {...handlers}
    />,
  );
  return handlers;
}

describe("TaskDrawer assignees and labels", () => {
  it("leaves both rows out until the page passes their callbacks", async () => {
    render(<TaskDrawer task={makeTask({})} selectTitleOnOpen={false} status="idle" {...base()} />);
    await screen.findByRole("dialog");
    expect(screen.queryByRole("combobox", { name: /^Assignees/ })).toBeNull();
    expect(screen.queryByRole("combobox", { name: /^Labels/ })).toBeNull();
  });

  it("puts Assignees then Labels after Due in the property block", async () => {
    renderWithPeople();
    const due = await screen.findByRole("button", { name: /^Due date/ });
    const block = due.parentElement as HTMLElement;
    const labels = [...block.children].map((child) => child.textContent);
    expect(
      labels.filter((text) => ["Priority", "Due", "Assignees", "Labels"].includes(text ?? "")),
    ).toEqual(["Priority", "Due", "Assignees", "Labels"]);
    expect(within(block).getByRole("combobox", { name: "Assignees: Ada One" })).toBeInTheDocument();
    expect(within(block).getByRole("combobox", { name: "Labels: none" })).toBeInTheDocument();
  });

  it("Escape in a picker closes only the picker", async () => {
    const { onClose, onAssigneesChange } = renderWithPeople();
    const trigger = await screen.findByRole("combobox", { name: "Assignees: Ada One" });
    trigger.focus();
    key(trigger, "ArrowDown");
    const search = await screen.findByRole("combobox", { name: "Search assignees" });
    await settled();
    key(search, "Enter");
    expect(onAssigneesChange).toHaveBeenCalledWith([]);
    key(search, "Escape");
    await waitFor(() => {
      expect(screen.queryByRole("combobox", { name: "Search assignees" })).toBeNull();
    });
    await settled();
    expect(onClose).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });

  it("Escape in a label rename cancels only the rename", async () => {
    const { onClose } = renderWithPeople();
    fireEvent.click(await screen.findByRole("button", { name: "Edit labels" }));
    const popup = await screen.findByRole("dialog", { name: "Edit labels" });
    await settled();
    fireEvent.click(within(popup).getByRole("button", { name: "Rename Bug" }));
    key(within(popup).getByRole("textbox", { name: "Rename Bug" }), "Escape");
    await settled();
    expect(screen.getByRole("dialog", { name: "Edit labels" })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
