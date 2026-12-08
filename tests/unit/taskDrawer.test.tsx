import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Task } from "../../src/features/board/data/types";
import { TaskDrawer } from "../../src/features/task/components/TaskDrawer";
import { EMPTY_TITLE_MESSAGE } from "../../src/features/task/components/useTitleDraft";
import { UNSAVABLE_TEXT } from "../../src/lib/storable";
import { expectSaidOnce, recordAnnouncements, timesSaid } from "./helpers/liveRegions";
import { makeTask } from "./helpers/tasks";

type Status = "idle" | "saving" | "saved";

interface Props {
  task: Task | null;
  selectTitleOnOpen?: boolean;
  onClose?: () => void;
  onTitleCommit?: (title: string) => void;
  status?: Status;
}

function renderDrawer({
  task,
  selectTitleOnOpen = false,
  onClose = vi.fn(),
  onTitleCommit = vi.fn(),
  status = "idle",
}: Props) {
  return render(
    <TaskDrawer
      {...fieldCallbacks()}
      task={task}
      selectTitleOnOpen={selectTitleOnOpen}
      onClose={onClose}
      onTitleCommit={onTitleCommit}
      status={status}
    />,
  );
}

/** The property callbacks, which these title and shell tests don't exercise. */
const fieldCallbacks = () => ({
  onStatusChange: vi.fn(),
  onPriorityChange: vi.fn(),
  onDueDateChange: vi.fn(),
  onDescriptionCommit: vi.fn(),
  onDelete: vi.fn(),
});

const titleField = () => screen.getByRole("textbox", { name: "Title" });

async function settled() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("TaskDrawer", () => {
  it("renders nothing when there is no task", () => {
    renderDrawer({ task: null });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is a dialog named by the task's title, with the key in its header", async () => {
    renderDrawer({ task: makeTask({ number: 14, title: "Fix login bug" }) });
    const dialog = await screen.findByRole("dialog", { name: "Fix login bug" });
    expect(dialog).toHaveTextContent("PB-14");
  });

  it("focuses the title on open without selecting it", async () => {
    renderDrawer({ task: makeTask({ title: "Plain open" }) });
    await settled();
    const field = titleField();
    expect(field).toHaveFocus();
    expect(field).toHaveValue("Plain open");
    expect(
      (field as HTMLTextAreaElement).selectionEnd - (field as HTMLTextAreaElement).selectionStart,
    ).toBe(0);
  });

  it("selects the whole title on open right after create", async () => {
    renderDrawer({ task: makeTask({ title: "Untitled task" }), selectTitleOnOpen: true });
    await settled();
    const field = titleField() as HTMLTextAreaElement;
    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe("Untitled task".length);
  });

  it("commits a changed title once on Enter and keeps focus", async () => {
    const onTitleCommit = vi.fn();
    renderDrawer({ task: makeTask({ title: "Old" }), onTitleCommit });
    await settled();
    fireEvent.change(titleField(), { target: { value: "  New title  " } });
    fireEvent.keyDown(titleField(), { key: "Enter" });
    expect(onTitleCommit).toHaveBeenCalledTimes(1);
    expect(onTitleCommit).toHaveBeenCalledWith("New title");
    expect(titleField()).toHaveFocus();
    fireEvent.blur(titleField());
    expect(onTitleCommit).toHaveBeenCalledTimes(1);
  });

  it("commits a changed title on blur", async () => {
    const onTitleCommit = vi.fn();
    renderDrawer({ task: makeTask({ title: "Old" }), onTitleCommit });
    await settled();
    fireEvent.change(titleField(), { target: { value: "Blurred" } });
    fireEvent.blur(titleField());
    expect(onTitleCommit).toHaveBeenCalledWith("Blurred");
  });

  it("does not commit an unchanged title, even with extra spaces", async () => {
    const onTitleCommit = vi.fn();
    renderDrawer({ task: makeTask({ title: "Same" }), onTitleCommit });
    await settled();
    fireEvent.keyDown(titleField(), { key: "Enter" });
    fireEvent.change(titleField(), { target: { value: " Same " } });
    fireEvent.blur(titleField());
    expect(onTitleCommit).not.toHaveBeenCalled();
  });

  it.each(["", "   "])("restores the title and says why for %j", async (value) => {
    const onTitleCommit = vi.fn();
    renderDrawer({ task: makeTask({ title: "Keep me" }), onTitleCommit });
    await settled();
    fireEvent.change(titleField(), { target: { value } });
    fireEvent.blur(titleField());
    expect(onTitleCommit).not.toHaveBeenCalled();
    expect(titleField()).toHaveValue("Keep me");
    expect(titleField()).toHaveAccessibleDescription(/A task needs a title/);
  });

  it("says an unsavable title once, tied to the field, and keeps it unsent", async () => {
    const onTitleCommit = vi.fn();
    renderDrawer({ task: makeTask({ title: "Keep me" }), onTitleCommit });
    await settled();
    recordAnnouncements();
    fireEvent.change(titleField(), { target: { value: "Bad\uD800title" } });
    fireEvent.blur(titleField());
    expect(onTitleCommit).not.toHaveBeenCalled();
    expect(titleField()).toHaveAttribute("aria-invalid", "true");
    expect(titleField()).toHaveAccessibleDescription(UNSAVABLE_TEXT);
    await expectSaidOnce(UNSAVABLE_TEXT);
    fireEvent.blur(titleField());
    expect(await timesSaid(UNSAVABLE_TEXT)).toBe(1);
    fireEvent.change(titleField(), { target: { value: "Fine" } });
    expect(titleField()).not.toHaveAttribute("aria-invalid");
    expect(await timesSaid(UNSAVABLE_TEXT)).toBe(1);
  });

  it("says once why an emptied title was put back", async () => {
    renderDrawer({ task: makeTask({ title: "Keep me" }) });
    await settled();
    recordAnnouncements();
    fireEvent.change(titleField(), { target: { value: "" } });
    fireEvent.blur(titleField());
    await expectSaidOnce(EMPTY_TITLE_MESSAGE);
  });

  it("caps the title at 200 characters and shows a count near the limit", async () => {
    renderDrawer({ task: makeTask({ title: "Short" }) });
    await settled();
    expect(titleField()).toHaveAttribute("maxLength", "200");
    expect(screen.queryByText(/\/200/)).toBeNull();
    fireEvent.change(titleField(), { target: { value: "x".repeat(185) } });
    expect(screen.getByText("185/200")).toBeInTheDocument();
  });

  it("Escape first restores an edited title, then closes", async () => {
    const onClose = vi.fn();
    const onTitleCommit = vi.fn();
    renderDrawer({ task: makeTask({ title: "Original" }), onClose, onTitleCommit });
    await settled();
    fireEvent.change(titleField(), { target: { value: "Edited" } });
    fireEvent.keyDown(titleField(), { key: "Escape" });
    expect(titleField()).toHaveValue("Original");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(titleField(), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onTitleCommit).not.toHaveBeenCalled();
  });

  it("closes from the Close button", async () => {
    const onClose = vi.fn();
    renderDrawer({ task: makeTask({ title: "Closable" }), onClose });
    fireEvent.click(await screen.findByRole("button", { name: "Close task" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("returns focus to the control that opened it", async () => {
    const task = makeTask({ title: "Round trip" });
    function Harness() {
      const [open, setOpen] = useState<Task | null>(null);
      return (
        <>
          <button
            type="button"
            onClick={() => {
              setOpen(task);
            }}
          >
            Open task
          </button>
          <TaskDrawer
            {...fieldCallbacks()}
            task={open}
            selectTitleOnOpen={false}
            onClose={() => {
              setOpen(null);
            }}
            onTitleCommit={vi.fn()}
            status="idle"
          />
        </>
      );
    }
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: "Open task" });
    trigger.focus();
    fireEvent.click(trigger);
    await settled();
    expect(titleField()).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Close task" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await settled();
    expect(trigger).toHaveFocus();
  });

  it("moves focus on close where finalFocus says, when the opener is gone", async () => {
    const task = makeTask({ title: "Moved card" });
    function Harness() {
      const [open, setOpen] = useState<Task | null>(null);
      return (
        <>
          {open === null && (
            <button
              type="button"
              onClick={() => {
                setOpen(task);
              }}
            >
              Open task
            </button>
          )}
          <button type="button">Card now</button>
          <TaskDrawer
            {...fieldCallbacks()}
            task={open}
            selectTitleOnOpen={false}
            onClose={() => {
              setOpen(null);
            }}
            onTitleCommit={vi.fn()}
            status="idle"
            finalFocus={() => screen.getByRole("button", { name: "Card now", hidden: true })}
          />
        </>
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Open task" }));
    await settled();

    fireEvent.click(screen.getByRole("button", { name: "Close task" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await settled();
    expect(screen.getByRole("button", { name: "Card now" })).toHaveFocus();
  });

  it("shows a failed save inside the drawer as an alert with Retry", async () => {
    const onRetry = vi.fn();
    render(
      <TaskDrawer
        {...fieldCallbacks()}
        task={makeTask({ title: "Failed save" })}
        selectTitleOnOpen={false}
        onClose={vi.fn()}
        onTitleCommit={vi.fn()}
        status="idle"
        saveError={{ message: "Could not save the change. Retry in a moment.", onRetry }}
      />,
    );
    const dialog = await screen.findByRole("dialog");

    const alert = within(dialog).getByRole("alert");
    expect(alert).toHaveTextContent("Could not save the change. Retry in a moment.");
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows no alert without a failed save", async () => {
    renderDrawer({ task: makeTask({ title: "Fine" }) });
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says Saved quietly in a polite live region", async () => {
    const task = makeTask({ title: "Saving" });
    const { rerender } = renderDrawer({ task, status: "saving" });
    await screen.findByRole("dialog");
    const region = screen.getByTestId("drawer-save-status");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).not.toHaveTextContent("Saved");
    rerender(
      <TaskDrawer
        {...fieldCallbacks()}
        task={task}
        selectTitleOnOpen={false}
        onClose={vi.fn()}
        onTitleCommit={vi.fn()}
        status="saved"
      />,
    );
    expect(region).toHaveTextContent("Saved");
  });

  it("shows the placeholder key for a task that has no number yet", async () => {
    renderDrawer({ task: makeTask({ title: "Fresh", number: 0 }) });
    const dialog = await screen.findByRole("dialog");
    expect(dialog).not.toHaveTextContent("PB-0");
    expect(dialog).toHaveTextContent("Key pending");
  });

  it("follows a new title from outside when the field is not being edited", async () => {
    const task = makeTask({ title: "Before" });
    const { rerender } = renderDrawer({ task });
    await settled();
    rerender(
      <TaskDrawer
        {...fieldCallbacks()}
        task={{ ...task, title: "After" }}
        selectTitleOnOpen={false}
        onClose={vi.fn()}
        onTitleCommit={vi.fn()}
        status="idle"
      />,
    );
    expect(titleField()).toHaveValue("After");
  });
});
