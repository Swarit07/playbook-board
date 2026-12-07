import { describe, expect, it } from "vitest";
import { boardSummary } from "../../src/lib/summary";
import { makeTask } from "./helpers/tasks";

const today = "2026-12-09";

describe("boardSummary", () => {
  it("is all zeros for an empty board", () => {
    expect(boardSummary([], today)).toEqual({ total: 0, done: 0, overdue: 0, percentComplete: 0 });
  });

  it("is 100% when everything is done, with nothing overdue even if dates have passed", () => {
    const tasks = [
      makeTask({ status: "done", due_date: "2026-12-01" }),
      makeTask({ status: "done" }),
    ];
    expect(boardSummary(tasks, today)).toEqual({
      total: 2,
      done: 2,
      overdue: 0,
      percentComplete: 100,
    });
  });

  it("counts a mixed board and rounds the percent to a whole number", () => {
    const tasks = [
      makeTask({ status: "done" }),
      makeTask({ status: "todo", due_date: "2026-12-08" }), // overdue
      makeTask({ status: "in_review", due_date: "2026-12-09" }), // today, not overdue
    ];
    expect(boardSummary(tasks, today)).toEqual({
      total: 3,
      done: 1,
      overdue: 1,
      percentComplete: 33,
    });
  });
});
