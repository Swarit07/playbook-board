import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { CommandMenu } from "../../src/features/command/components/CommandMenu";
import type { Task } from "../../src/features/board/data/types";
import { makeTask } from "./helpers/tasks";

async function settled() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const key = (code: string) => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: code, code });
};

const tasks: Task[] = [
  makeTask({ number: 1, title: "Fix login", status: "in_review", priority: "urgent" }),
  makeTask({ number: 2, title: "Write docs", status: "todo" }),
];

function Harness(props: {
  onOpenTask?: (id: string) => void;
  onShowTasks?: (ids: string[]) => void;
  run?: () => void;
  go?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        Open menu
      </button>
      <CommandMenu
        open={open}
        onClose={() => {
          setOpen(false);
        }}
        tasks={tasks}
        today="2026-12-09"
        labels={[]}
        taskLabels={new Map()}
        actions={[{ id: "new", label: "New task", shortcut: "N", run: props.run ?? vi.fn() }]}
        destinations={[{ id: "insights", label: "Insights", go: props.go ?? vi.fn() }]}
        onOpenTask={props.onOpenTask ?? vi.fn()}
        onShowTasks={props.onShowTasks ?? vi.fn()}
      />
    </>
  );
}

async function openMenu(props: Parameters<typeof Harness>[0] = {}) {
  render(<Harness {...props} />);
  const opener = screen.getByRole("button", { name: "Open menu" });
  opener.focus();
  fireEvent.click(opener);
  const dialog = await screen.findByRole("dialog", { name: "Command menu" });
  await settled();
  const input = within(dialog).getByRole("combobox", { name: "Search tasks or run a command" });
  return { opener, dialog, input };
}

const active = (input: HTMLElement) => {
  const id = input.getAttribute("aria-activedescendant");
  return id ? document.getElementById(id) : null;
};

describe("CommandMenu", () => {
  it("opens with the search focused and the four groups as one labelled listbox", async () => {
    const { input } = await openMenu();
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("aria-expanded", "true");
    const listbox = screen.getByRole("listbox");
    expect(input).toHaveAttribute("aria-controls", listbox.id);
    expect(within(listbox).getAllByRole("group")).toHaveLength(4);
    for (const name of ["Actions", "Quick answers", "Tasks", "Go to"]) {
      expect(within(listbox).getByRole("group", { name })).toBeInTheDocument();
    }
    expect(active(input)).toHaveAccessibleName(/New task/);
    expect(active(input)).toHaveAttribute("aria-selected", "true");
  });

  it("arrows move across groups as one list, with Home and End", async () => {
    const { input } = await openMenu();
    key("ArrowDown");
    expect(active(input)).toHaveAccessibleName("Summarize the board");
    key("ArrowUp");
    key("ArrowUp");
    expect(active(input)).toHaveAccessibleName("Insights");
    key("Home");
    expect(active(input)).toHaveAccessibleName(/New task/);
    key("End");
    expect(active(input)).toHaveAccessibleName("Insights");
  });

  it("typing filters every group, matching tasks by title and key", async () => {
    const { input } = await openMenu();
    fireEvent.change(input, { target: { value: "pb-2" } });
    const listbox = screen.getByRole("listbox");
    expect(within(listbox).getAllByRole("group")).toHaveLength(1);
    expect(within(listbox).getByRole("option", { name: /Write docs/ })).toBeInTheDocument();
    expect(active(input)).toHaveAccessibleName(/Write docs/);
    fireEvent.change(input, { target: { value: "overdue" } });
    expect(
      within(screen.getByRole("listbox")).getByRole("option", { name: "What is overdue?" }),
    ).toBeInTheDocument();
  });

  it("says No results with the query as plain text", async () => {
    const { input } = await openMenu();
    fireEvent.change(input, { target: { value: "<b>zzz</b>" } });
    const empty = screen.getByText("No results for “<b>zzz</b>”");
    expect(empty.querySelector("b")).toBeNull();
    expect(input).not.toHaveAttribute("aria-activedescendant");
  });

  it("Enter runs an action and closes, returning focus", async () => {
    const run = vi.fn();
    const { opener } = await openMenu({ run });
    key("Enter");
    expect(run).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await settled();
    expect(opener).toHaveFocus();
  });

  it("Enter on a task opens it", async () => {
    const onOpenTask = vi.fn();
    const { input } = await openMenu({ onOpenTask });
    fireEvent.change(input, { target: { value: "login" } });
    key("Enter");
    expect(onOpenTask).toHaveBeenCalledTimes(1);
    expect(onOpenTask).toHaveBeenCalledWith(tasks[0]?.id);
  });

  it("Enter on a destination goes there", async () => {
    const go = vi.fn();
    const { input } = await openMenu({ go });
    fireEvent.change(input, { target: { value: "insights" } });
    key("Enter");
    expect(go).toHaveBeenCalledTimes(1);
  });

  it("a quick answer shows in place, and Show these hands back its tasks", async () => {
    const onShowTasks = vi.fn();
    const { input, dialog } = await openMenu({ onShowTasks });
    fireEvent.change(input, { target: { value: "review" } });
    key("Enter");
    const answer = within(dialog).getByRole("status");
    expect(answer).toHaveTextContent("What is waiting on review?");
    expect(answer).toHaveTextContent("1 task is waiting on review: PB-1 Fix login.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Show these tasks" }));
    expect(onShowTasks).toHaveBeenCalledWith([tasks[0]?.id]);
  });

  it("Escape clears the answer and query first, and closes second", async () => {
    const { input, opener } = await openMenu();
    fireEvent.change(input, { target: { value: "review" } });
    key("Enter");
    key("Escape");
    expect(screen.queryByRole("status")).toBeNull();
    expect(input).toHaveValue("review");
    key("Escape");
    expect(input).toHaveValue("");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    key("Escape");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    await settled();
    expect(opener).toHaveFocus();
  });

  it("leaves focus in a dialog opened while it was closing", async () => {
    const { opener } = await openMenu();
    key("Escape");
    // A layer the closing menu's action opened, such as the task drawer.
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const field = document.createElement("input");
    dialog.append(field);
    document.body.append(dialog);
    field.focus();

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Command menu" })).toBeNull();
    });
    await settled();
    expect(field).toHaveFocus();
    expect(opener).not.toHaveFocus();
    dialog.remove();
  });

  it("has a close button for touch screen readers", async () => {
    const { dialog } = await openMenu();
    expect(
      within(dialog).getByRole("button", { name: "Esc, close command menu" }),
    ).toBeInTheDocument();
  });
});
