import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FilterBar } from "../../src/features/board/components/FilterBar";
import { NO_FILTERS, type BoardFilters } from "../../src/lib/filters";
import { makeLabel, makeMember } from "./helpers/people";

async function settled() {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const key = (target: Element, code: string) => {
  fireEvent.keyDown(target, { key: code, code });
};

const ada = makeMember({ name: "Ada One" });
const bo = makeMember({ name: "Bo Two" });
const bug = makeLabel({ name: "Bug" });

function renderBar(filters: BoardFilters = NO_FILTERS) {
  const onChange = vi.fn();
  const onClear = vi.fn();
  render(
    <FilterBar
      filters={filters}
      members={[ada, bo]}
      labels={[bug]}
      onChange={onChange}
      onClear={onClear}
    />,
  );
  return { onChange, onClear };
}

describe("FilterBar", () => {
  it("says each quick filter's count in its name, once", () => {
    render(
      <FilterBar
        filters={NO_FILTERS}
        members={[]}
        labels={[]}
        quickCounts={{ all: 10, urgent_high: 3, due_this_week: 1 }}
        onChange={vi.fn()}
        onClear={vi.fn()}
      />,
    );
    expect(screen.getByRole("radio", { name: "All, 10 tasks" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Urgent and high, 3 tasks" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Due this week, 1 task" })).toBeInTheDocument();
  });

  it("is a named group with the title field, quick filters and pickers", () => {
    renderBar();
    const group = screen.getByRole("group", { name: "Filters" });
    expect(within(group).getByRole("searchbox", { name: "Filter by title" })).toBeInTheDocument();
    const quick = within(group).getByRole("radiogroup", { name: "Quick filter" });
    expect(
      within(quick)
        .getAllByRole("radio")
        .map((radio) => radio.textContent),
    ).toEqual(["All", "Urgent and high", "Due this week"]);
    expect(within(group).getByRole("combobox", { name: "Assignees: none" })).toBeInTheDocument();
    expect(within(group).getByRole("combobox", { name: "Labels: none" })).toBeInTheDocument();
  });

  it("typing changes only the text", () => {
    const filters = { ...NO_FILTERS, assigneeIds: [ada.id] };
    const { onChange } = renderBar(filters);
    fireEvent.change(screen.getByRole("searchbox", { name: "Filter by title" }), {
      target: { value: "login" },
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ ...filters, text: "login" });
  });

  it("the quick filters are one choice, moved by arrow keys, changing only quick", async () => {
    const filters = { ...NO_FILTERS, text: "x" };
    const { onChange } = renderBar(filters);
    const all = screen.getByRole("radio", { name: "All" });
    expect(all).toHaveAttribute("aria-checked", "true");
    all.focus();
    key(all, "ArrowRight");
    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith({ ...filters, quick: "urgent_high" });
    });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("marks the active quick filter with a check, not color alone", () => {
    renderBar({ ...NO_FILTERS, quick: "due_this_week" });
    const active = screen.getByRole("radio", { name: "Due this week" });
    expect(active).toHaveAttribute("aria-checked", "true");
    expect(active.querySelector("svg")).not.toBeNull();
    expect(screen.getByRole("radio", { name: "All" }).querySelector("svg")).toBeNull();
  });

  it("the assignee picker changes only the assignees and offers no create", async () => {
    const filters = { ...NO_FILTERS, labelIds: [bug.id] };
    const { onChange } = renderBar(filters);
    const trigger = screen.getByRole("combobox", { name: "Assignees: none" });
    trigger.focus();
    key(trigger, "ArrowDown");
    const search = await screen.findByRole("combobox", { name: "Search assignees" });
    await settled();
    key(search, "ArrowDown");
    key(search, "Enter");
    expect(onChange).toHaveBeenCalledWith({ ...filters, assigneeIds: [ada.id] });
    fireEvent.change(search, { target: { value: "nobody" } });
    await settled();
    expect(screen.queryByRole("option", { name: /Create/ })).toBeNull();
    expect(screen.getByText("No matches.")).toBeInTheDocument();
  });

  it("the label picker changes only the labels", async () => {
    const { onChange } = renderBar();
    fireEvent.click(screen.getByRole("combobox", { name: "Labels: none" }));
    const search = await screen.findByRole("combobox", { name: "Search labels" });
    await settled();
    key(search, "ArrowDown");
    key(search, "Enter");
    expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, labelIds: [bug.id] });
  });

  it("shows an active picker by what it holds", () => {
    renderBar({ ...NO_FILTERS, assigneeIds: [ada.id], labelIds: [bug.id] });
    const assignees = screen.getByRole("combobox", { name: "Assignees: Ada One" });
    expect(assignees).toHaveAttribute("data-active");
    expect(within(assignees).getByText("AO")).toBeInTheDocument();
    expect(
      within(screen.getByRole("combobox", { name: "Labels: Bug" })).getByText("Bug"),
    ).toBeInTheDocument();
  });

  it("shows Clear only while filtering, and Clear calls back once", () => {
    const { rerender } = render(
      <FilterBar
        filters={NO_FILTERS}
        members={[]}
        labels={[]}
        onChange={vi.fn()}
        onClear={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
    const onClear = vi.fn();
    rerender(
      <FilterBar
        filters={{ ...NO_FILTERS, quick: "urgent_high" }}
        members={[]}
        labels={[]}
        onChange={vi.fn()}
        onClear={onClear}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("moves focus to the title filter when Clear takes itself away", () => {
    renderBar({ ...NO_FILTERS, text: "notes" });
    const clear = screen.getByRole("button", { name: "Clear filters" });
    clear.focus();
    fireEvent.click(clear);
    expect(screen.getByRole("searchbox", { name: "Filter by title" })).toHaveFocus();
  });
});

describe("FilterBar tasks from a quick answer", () => {
  const T1 = "00000000-0000-4000-8000-0000000000c1";
  const T2 = "00000000-0000-4000-8000-0000000000c2";

  function renderWithTasks(taskIds: string[], onBoard: number) {
    const onChange = vi.fn();
    const filters: BoardFilters = { ...NO_FILTERS, quick: "urgent_high", taskIds };
    render(
      <FilterBar
        filters={filters}
        members={[]}
        labels={[]}
        listedTasksOnBoard={onBoard}
        onChange={onChange}
        onClear={vi.fn()}
      />,
    );
    return { onChange, filters };
  }

  it("shows no chip without a task list", () => {
    renderBar();
    expect(screen.queryByText(/from a quick answer/)).not.toBeInTheDocument();
  });

  it("counts only the listed tasks still on the board", () => {
    renderWithTasks([T1, T2], 1);
    expect(screen.getByText("1 task from a quick answer")).toBeInTheDocument();
  });

  it("uses the plural for several tasks", () => {
    renderWithTasks([T1, T2], 2);
    expect(screen.getByText("2 tasks from a quick answer")).toBeInTheDocument();
  });

  it("removes only the task list, by keyboard", () => {
    const { onChange } = renderWithTasks([T1, T2], 2);
    const remove = screen.getByRole("button", { name: "Remove the quick answer filter" });
    remove.focus();
    expect(remove).toHaveFocus();
    fireEvent.click(remove);
    expect(onChange).toHaveBeenCalledWith({ ...NO_FILTERS, quick: "urgent_high" });
  });
});
