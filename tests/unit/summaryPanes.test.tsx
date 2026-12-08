import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DueAheadPane } from "../../src/features/summary/components/DueAheadPane";
import { NextUpTable } from "../../src/features/summary/components/NextUpTable";
import { OpenTasksPane } from "../../src/features/summary/components/OpenTasksPane";
import { WorkByLabelPane } from "../../src/features/summary/components/WorkByLabelPane";
import { makeLabel } from "./helpers/people";
import { makeTask } from "./helpers/tasks";

const today = "2026-12-09";
const createdOn = (date: string) => {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return new Date(y, m - 1, d, 12).toISOString();
};

describe("OpenTasksPane", () => {
  it("shows open, done and percent as labelled text, and the line with a text alternative", () => {
    const tasks = [
      makeTask({ status: "done", created_at: createdOn("2026-12-05") }),
      makeTask({ created_at: createdOn("2026-12-09") }),
    ];
    render(<OpenTasksPane tasks={tasks} today={today} />);
    const pane = screen.getByRole("region", { name: "Open work" });
    expect(within(pane).getByText("Open tasks")).toBeInTheDocument();
    expect(within(pane).getByTestId("open-count")).toHaveTextContent("1");
    expect(pane).toHaveTextContent("1 done");
    expect(pane).toHaveTextContent("of 2 · 50% complete");
    expect(within(pane).getByRole("img")).toHaveAccessibleName(
      "Tasks on the board grew from 1 on Dec 5 to 2 on Dec 9",
    );
  });

  it("has an empty state in the chart's place", () => {
    render(<OpenTasksPane tasks={[]} today={today} />);
    const pane = screen.getByRole("region", { name: "Open work" });
    expect(within(pane).getByText("No tasks yet.")).toBeInTheDocument();
    expect(within(pane).queryByRole("img")).toBeNull();
  });
});

describe("DueAheadPane", () => {
  const tasks = [
    makeTask({ number: 2, title: "Late one", due_date: "2026-12-07", priority: "urgent" }),
    makeTask({ number: 3, title: "Today one", due_date: "2026-12-09", priority: "high" }),
    makeTask({ number: 4, title: "Soon one", due_date: "2026-12-11" }),
    makeTask({ number: 5, title: "Later one", due_date: "2026-12-20" }),
  ];

  it("counts, says how many this week and what is next", () => {
    render(<DueAheadPane tasks={tasks} today={today} onOpenTask={vi.fn()} />);
    const pane = screen.getByRole("region", { name: "Due ahead" });
    expect(within(pane).getByTestId("due-count")).toHaveTextContent("4");
    expect(pane).toHaveTextContent("2 by Dec 12");
    expect(pane).toHaveTextContent("Next: PB-2 · Dec 7");
  });

  it("names each mark with its urgency and priority in words, and opens it", () => {
    const onOpenTask = vi.fn();
    render(<DueAheadPane tasks={tasks} today={today} onOpenTask={onOpenTask} />);
    const late = screen.getByRole("button", {
      name: "PB-2 Late one, due Dec 7, overdue, Urgent priority",
    });
    expect(late.querySelector("svg[data-icon=alert]")).not.toBeNull();
    const now = screen.getByRole("button", {
      name: "PB-3 Today one, due Dec 9, due today, High priority",
    });
    expect(now.querySelector("svg[data-icon=clock]")).not.toBeNull();
    expect(
      screen.getByRole("button", { name: /^PB-4 Soon one, due Dec 11, due soon/ }),
    ).toBeInTheDocument();
    const later = screen.getByRole("button", {
      name: "PB-5 Later one, due Dec 20, Medium priority",
    });
    expect(later.querySelector("svg")).toBeNull();
    later.focus();
    fireEvent.click(later);
    expect(onOpenTask).toHaveBeenCalledWith(tasks[3]?.id);
  });

  it("says Nothing scheduled when nothing is due", () => {
    render(
      <DueAheadPane tasks={[makeTask({ due_date: null })]} today={today} onOpenTask={vi.fn()} />,
    );
    const pane = screen.getByRole("region", { name: "Due ahead" });
    expect(pane).toHaveTextContent("Next: Nothing scheduled");
    expect(within(pane).getByText("Nothing due in the next two weeks.")).toBeInTheDocument();
  });
});

describe("WorkByLabelPane", () => {
  const bug = makeLabel({ name: "Bug", color: "orange" });
  const web = makeLabel({ name: "Web", color: "blue" });
  const tasks = [makeTask({}), makeTask({}), makeTask({})];
  const links = new Map([
    [tasks[0]?.id ?? "", [bug.id, web.id]],
    [tasks[1]?.id ?? "", [web.id]],
  ]);

  function renderPane(activeLabelIds: string[] = []) {
    const onToggleLabel = vi.fn();
    render(
      <WorkByLabelPane
        tasks={tasks}
        labels={[bug, web]}
        taskLabels={links}
        activeLabelIds={activeLabelIds}
        onToggleLabel={onToggleLabel}
      />,
    );
    return onToggleLabel;
  }

  it("makes each label tile a button named by label, count and share, toggling by keyboard", () => {
    const onToggleLabel = renderPane();
    const web2 = screen.getByRole("button", { name: /^Web, 2 \(tasks\), \d+%$/ });
    expect(web2).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: /^Bug, 1 \(task\), \d+%$/ })).toBeInTheDocument();
    web2.focus();
    fireEvent.click(web2);
    expect(onToggleLabel).toHaveBeenCalledTimes(1);
    expect(onToggleLabel).toHaveBeenCalledWith(web.id);
  });

  it("marks the active tile pressed and with a check", () => {
    renderPane([bug.id]);
    const active = screen.getByRole("button", { name: /^Bug, 1 \(task\), \d+%$/ });
    expect(active).toHaveAttribute("aria-pressed", "true");
    expect(active.querySelector("svg")).not.toBeNull();
    expect(
      screen.getByRole("button", { name: /^Web, 2 \(tasks\), \d+%$/ }).querySelector("svg"),
    ).toBeNull();
  });

  it("gives unlabeled work a plain neutral tile and a table as the text alternative", () => {
    renderPane();
    expect(screen.queryByRole("button", { name: /No label/ })).toBeNull();
    expect(screen.getByTestId("tile-unlabeled")).toHaveTextContent("No label");
    const table = screen.getByRole("table", { name: "Tasks by label" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(
      rows.map((row) => [...row.querySelectorAll("th,td")].map((cell) => cell.textContent)),
    ).toEqual([
      ["Web", "2", "67%"],
      ["Bug", "1", "33%"],
      ["No label", "1", "33%"],
    ]);
  });

  it("says No tasks yet for an empty board", () => {
    render(
      <WorkByLabelPane
        tasks={[]}
        labels={[bug]}
        taskLabels={new Map()}
        activeLabelIds={[]}
        onToggleLabel={vi.fn()}
      />,
    );
    expect(screen.getByText("No tasks yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("NextUpTable", () => {
  it("is a real table with headers, rows opening by keyboard, and and N more", () => {
    const onOpenTask = vi.fn();
    const tasks = Array.from({ length: 7 }, (_, i) =>
      makeTask({
        title: `Job ${String(i + 1)}`,
        priority: i === 0 ? "urgent" : "normal",
        due_date: i === 0 ? "2026-12-08" : null,
      }),
    );
    render(<NextUpTable tasks={tasks} today={today} onOpenTask={onOpenTask} />);
    const table = screen.getByRole("table", { name: "Next up" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Task", "Due", "Priority"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("Job 1");
    expect(rows[0]).toHaveTextContent("Dec 8");
    expect(rows[0]).toHaveTextContent("Overdue");
    expect(rows[0]).toHaveTextContent("Urgent");
    expect(rows[1]).toHaveTextContent("No due date");
    const open = within(rows[0] as HTMLElement).getByRole("button", { name: "Job 1" });
    open.focus();
    fireEvent.click(open);
    expect(onOpenTask).toHaveBeenCalledWith(tasks[0]?.id);
    expect(screen.getByText("and 2 more")).toBeInTheDocument();
  });

  it("says when nothing is open", () => {
    render(
      <NextUpTable tasks={[makeTask({ status: "done" })]} today={today} onOpenTask={vi.fn()} />,
    );
    expect(screen.getByText("Nothing open. Every task is done.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("the top panes' fixed height", () => {
  const well = (name: string) =>
    screen.getByRole("region", { name }).querySelector("[data-kpi-well]");

  it("keeps the Open work well at one height, empty or with tasks", () => {
    const { unmount } = render(<OpenTasksPane tasks={[]} today={today} />);
    expect(well("Open work")).toHaveClass("h-(--kpi-well-height)");
    unmount();
    render(<OpenTasksPane tasks={[makeTask({ created_at: createdOn(today) })]} today={today} />);
    expect(well("Open work")).toHaveClass("h-(--kpi-well-height)");
  });

  it("keeps the Due ahead well at one height, empty or with tasks", () => {
    const { unmount } = render(<DueAheadPane tasks={[]} today={today} onOpenTask={vi.fn()} />);
    expect(well("Due ahead")).toHaveClass("h-(--kpi-well-height)");
    unmount();
    render(
      <DueAheadPane
        tasks={[makeTask({ due_date: "2026-12-10" })]}
        today={today}
        onOpenTask={vi.fn()}
      />,
    );
    expect(well("Due ahead")).toHaveClass("h-(--kpi-well-height)");
  });

  it("draws only the lanes the well has room for, and counts the rest in words", () => {
    // jsdom lays nothing out: give the lanes area 90 px, a mark 20 px set 6 px above the axis,
    // and 24 px lanes, as the browser does. Three lanes fit.
    const spies = [
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(90),
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20),
      vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockReturnValue(64),
    ];
    const computed = vi
      .spyOn(CSSStyleDeclaration.prototype, "getPropertyValue")
      .mockReturnValue("24px");
    const crowded = Array.from({ length: 12 }, (_, i) =>
      makeTask({ number: i + 1, title: `Same day ${String(i + 1)}`, due_date: "2026-12-10" }),
    );
    render(<DueAheadPane tasks={crowded} today={today} onOpenTask={vi.fn()} />);
    for (const spy of [...spies, computed]) spy.mockRestore();

    const list = screen.getByRole("list", { name: "Due in the next two weeks" });
    expect(within(list).getAllByRole("button")).toHaveLength(3);
    const more = screen
      .getByRole("region", { name: "Due ahead" })
      .querySelector("[data-timeline-more]");
    expect(more).toHaveTextContent(/^and 9 more: PB-4 Same day 4, .*PB-12 Same day 12$/);
  });

  it("draws every mark, and says nothing more, where nothing is laid out to measure", () => {
    const crowded = Array.from({ length: 12 }, (_, i) =>
      makeTask({ number: i + 1, title: `Same day ${String(i + 1)}`, due_date: "2026-12-10" }),
    );
    render(<DueAheadPane tasks={crowded} today={today} onOpenTask={vi.fn()} />);
    const list = screen.getByRole("list", { name: "Due in the next two weeks" });
    expect(within(list).getAllByRole("button")).toHaveLength(12);
    expect(screen.queryByText(/more/)).toBeNull();
  });

  it("pins the date axis under the lanes, outside them", () => {
    render(
      <DueAheadPane
        tasks={[makeTask({ due_date: "2026-12-10" })]}
        today={today}
        onOpenTask={vi.fn()}
      />,
    );
    const axis = screen
      .getByRole("region", { name: "Due ahead" })
      .querySelector("[data-timeline-axis]");
    expect(axis).toHaveTextContent("Today");
    expect(axis?.closest("[data-timeline-lanes]")).toBeNull();
    expect(axis?.closest("[data-kpi-well]")).not.toBeNull();
  });
});
