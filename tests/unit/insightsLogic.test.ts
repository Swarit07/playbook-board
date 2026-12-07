import { describe, expect, it } from "vitest";
import { groupByStatus } from "../../src/features/board/components/statuses";
import {
  completion,
  DUE_NEXT_LIMIT,
  dueNext,
  flow,
  priorityMix,
} from "../../src/features/insights/insightsData";
import { nextUp } from "../../src/features/summary/nextUp";
import { boardSummary } from "../../src/lib/summary";
import { makeTask } from "./helpers/tasks";

const TODAY = "2026-12-07";

const typical = () => [
  makeTask({ status: "todo", priority: "low", due_date: "2026-12-20" }),
  makeTask({ status: "todo", priority: "high", due_date: "2026-12-18" }),
  makeTask({ status: "in_progress", priority: "urgent", due_date: "2026-12-05" }),
  makeTask({ status: "in_progress", priority: "normal", due_date: "2026-12-10" }),
  makeTask({ status: "in_review", priority: "high", due_date: "2026-12-07" }),
  makeTask({ status: "done", priority: "high", due_date: "2026-12-01" }),
  makeTask({ status: "done", priority: "low" }),
];

describe("flow", () => {
  it("counts every column in board order, zero on an empty board", () => {
    expect(flow([])).toEqual({
      max: 0,
      columns: [
        { status: "todo", name: "To Do", count: 0 },
        { status: "in_progress", name: "In Progress", count: 0 },
        { status: "in_review", name: "In Review", count: 0 },
        { status: "done", name: "Done", count: 0 },
      ],
    });
  });

  it("agrees with the board's own grouping", () => {
    const tasks = typical();
    const groups = groupByStatus(tasks);
    const result = flow(tasks);
    expect(result.columns.map((c) => c.count)).toEqual([
      groups.todo.length,
      groups.in_progress.length,
      groups.in_review.length,
      groups.done.length,
    ]);
    expect(result.max).toBe(2);
  });
});

describe("completion", () => {
  it("is all zero on an empty board", () => {
    expect(completion([], TODAY)).toEqual({ percent: 0, done: 0, total: 0, open: 0, hot: 0 });
  });

  it("matches the board summary and counts open high or urgent", () => {
    const tasks = typical();
    const summary = boardSummary(tasks, TODAY);
    const result = completion(tasks, TODAY);
    expect(result.percent).toBe(summary.percentComplete);
    expect(result.done).toBe(summary.done);
    expect(result.total).toBe(summary.total);
    expect(result.open).toBe(5);
    // The Done high task is not counted.
    expect(result.hot).toBe(3);
  });

  it("reaches 100 only when every task is done", () => {
    expect(completion([makeTask({ status: "done" })], TODAY).percent).toBe(100);
  });
});

describe("dueNext", () => {
  it("lists open dated tasks by date, then number, Done and undated left out", () => {
    const tasks = typical();
    const { rows, more } = dueNext(tasks, TODAY);
    expect(rows.map((row) => row.task.due_date)).toEqual([
      "2026-12-05",
      "2026-12-07",
      "2026-12-10",
      "2026-12-18",
      "2026-12-20",
    ]);
    expect(rows.map((row) => row.urgency)).toEqual(["overdue", "today", "soon", "later", "later"]);
    expect(more).toBe(0);
  });

  it("stops at the limit and says how many more", () => {
    const tasks = Array.from({ length: DUE_NEXT_LIMIT + 2 }, () =>
      makeTask({ due_date: "2026-12-09" }),
    );
    const { rows, more } = dueNext(tasks, TODAY);
    expect(rows).toHaveLength(DUE_NEXT_LIMIT);
    expect(more).toBe(2);
    // Ties keep task number order.
    expect(rows.map((row) => row.task.number)).toEqual(
      [...rows].map((row) => row.task.number).sort((a, b) => a - b),
    );
  });

  it("is empty with nothing dated", () => {
    expect(dueNext([makeTask()], TODAY)).toEqual({ rows: [], more: 0 });
  });
});

describe("priorityMix", () => {
  it("counts open tasks from Urgent to Low, unknown values as Medium", () => {
    const tasks = [...typical(), makeTask({ priority: "whatever" })];
    const mix = priorityMix(tasks);
    expect(mix.open).toBe(6);
    expect(mix.slices.map((s) => [s.priority, s.name, s.count])).toEqual([
      ["urgent", "Urgent", 1],
      ["high", "High", 2],
      ["normal", "Medium", 2],
      ["low", "Low", 1],
    ]);
    expect(mix.slices.reduce((sum, s) => sum + s.count, 0)).toBe(mix.open);
  });

  it("covers the same open tasks as Next up", () => {
    const tasks = typical();
    expect(priorityMix(tasks).open).toBe(nextUp(tasks, Number.POSITIVE_INFINITY).rows.length);
  });

  it("agrees with Completion on high and urgent", () => {
    const tasks = typical();
    const [urgent, high] = priorityMix(tasks).slices;
    expect((urgent?.count ?? 0) + (high?.count ?? 0)).toBe(completion(tasks, TODAY).hot);
  });

  it("is all zero with nothing open", () => {
    const mix = priorityMix([makeTask({ status: "done" })]);
    expect(mix.open).toBe(0);
    expect(mix.slices.every((s) => s.count === 0 && s.percent === 0)).toBe(true);
  });
});
