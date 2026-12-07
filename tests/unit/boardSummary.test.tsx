import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BoardSummary } from "../../src/features/board/components/BoardSummary";
import { NoMatches } from "../../src/features/board/components/NoMatches";

describe("BoardSummary", () => {
  it("states each number as text with its label", () => {
    render(<BoardSummary summary={{ total: 12, done: 5, overdue: 2, percentComplete: 42 }} />);
    const list = screen.getByRole("list", { name: "Board summary" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.lastElementChild?.textContent),
    ).toEqual(["12 tasks", "5 done", "2 overdue", "42% complete"]);
  });

  it("says one task in the singular and 0% for an empty board", () => {
    const { rerender } = render(
      <BoardSummary summary={{ total: 1, done: 0, overdue: 0, percentComplete: 0 }} />,
    );
    expect(screen.getByText("1 task")).toBeInTheDocument();
    rerender(<BoardSummary summary={{ total: 0, done: 0, overdue: 0, percentComplete: 0 }} />);
    expect(screen.getByText("0 tasks")).toBeInTheDocument();
    expect(screen.getByText("0% complete")).toBeInTheDocument();
  });
});

describe("NoMatches", () => {
  it("has the exact copy and a Clear action that calls back once", () => {
    const onClear = vi.fn();
    render(<NoMatches onClear={onClear} />);
    expect(screen.getByText("No tasks match these filters.")).toBeInTheDocument();
    const clear = screen.getByRole("button", { name: "Clear filters" });
    clear.focus();
    fireEvent.click(clear);
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
