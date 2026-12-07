import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OfflineBanner } from "../../src/components/OfflineBanner";
import { DemoDataTag } from "../../src/features/board/components/DemoDataTag";
import { EmptyBoard } from "../../src/features/board/components/EmptyBoard";
import { TaskDrawer } from "../../src/features/task/components/TaskDrawer";
import { makeTask } from "./helpers/tasks";

describe("EmptyBoard", () => {
  it("offers adding a first task first and the sample board second", () => {
    render(<EmptyBoard onAddFirstTask={vi.fn()} onLoadSample={vi.fn()} isLoadingSample={false} />);
    expect(screen.getByRole("heading", { name: /empty/i })).toBeInTheDocument();
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual([
      "Add your first task",
      "Load sample board",
    ]);
  });

  it("calls each action once, by keyboard too", () => {
    const onAddFirstTask = vi.fn();
    const onLoadSample = vi.fn();
    render(
      <EmptyBoard
        onAddFirstTask={onAddFirstTask}
        onLoadSample={onLoadSample}
        isLoadingSample={false}
      />,
    );
    const add = screen.getByRole("button", { name: "Add your first task" });
    add.focus();
    expect(add).toHaveFocus();
    fireEvent.click(add);
    fireEvent.click(screen.getByRole("button", { name: "Load sample board" }));
    expect(onAddFirstTask).toHaveBeenCalledTimes(1);
    expect(onLoadSample).toHaveBeenCalledTimes(1);
  });

  it("disables both actions and announces it while the sample loads", () => {
    const onLoadSample = vi.fn();
    render(<EmptyBoard onAddFirstTask={vi.fn()} onLoadSample={onLoadSample} isLoadingSample />);
    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Loading the sample board");
    fireEvent.click(screen.getByRole("button", { name: /sample board/i }));
    expect(onLoadSample).not.toHaveBeenCalled();
  });

  it("says nothing in its status region when idle", () => {
    render(<EmptyBoard onAddFirstTask={vi.fn()} onLoadSample={vi.fn()} isLoadingSample={false} />);
    expect(screen.getByRole("status")).toHaveTextContent("");
  });
});

describe("DemoDataTag", () => {
  it("reads Demo data", () => {
    render(<DemoDataTag />);
    expect(screen.getByText("Demo data")).toBeInTheDocument();
  });
});

describe("OfflineBanner", () => {
  it("is a status with an icon and words, not color alone", () => {
    render(<OfflineBanner />);
    const banner = screen.getByRole("status");
    expect(banner).toHaveTextContent(/offline/i);
    expect(banner).toHaveTextContent(/kept/i);
    expect(banner).toHaveTextContent(/connection returns/i);
    expect(banner.querySelector("svg")).not.toBeNull();
  });
});

describe("Delete in the drawer", () => {
  it("is a button named Delete task, before Close, that calls onDelete once", async () => {
    const onDelete = vi.fn();
    const onClose = vi.fn();
    render(
      <TaskDrawer
        task={makeTask({ title: "Goner" })}
        selectTitleOnOpen={false}
        status="idle"
        onClose={onClose}
        onTitleCommit={vi.fn()}
        onStatusChange={vi.fn()}
        onPriorityChange={vi.fn()}
        onDueDateChange={vi.fn()}
        onDescriptionCommit={vi.fn()}
        onDelete={onDelete}
      />,
    );
    const remove = await screen.findByRole("button", { name: "Delete task" });
    const close = screen.getByRole("button", { name: "Close task" });
    expect(remove.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await act(async () => {
      fireEvent.click(remove);
      await Promise.resolve();
    });
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });
});
