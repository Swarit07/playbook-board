import { describe, expect, it } from "vitest";
import { searchTasks } from "../../src/features/command/commandSearch";
import { quickAnswers } from "../../src/features/command/quickAnswers";
import { nextUp } from "../../src/features/summary/nextUp";
import { boardSummary } from "../../src/lib/summary";
import { makeTask } from "./helpers/tasks";

const today = "2026-12-09";
const answersFor = (tasks: ReturnType<typeof makeTask>[]) =>
  Object.fromEntries(
    quickAnswers({ tasks, today, labels: [], taskLabels: new Map() }).map((a) => [a.id, a]),
  );

describe("quickAnswers", () => {
  it("asks the fixed questions, in order, with no AI wording", () => {
    const questions = quickAnswers({ tasks: [], today, labels: [], taskLabels: new Map() }).map(
      (a) => a.question,
    );
    expect(questions).toEqual([
      "Summarize the board",
      "What is waiting on review?",
      "What should I do next?",
      "What is overdue?",
    ]);
    expect(questions.join(" ")).not.toMatch(/ask|think|ai\b/i);
  });

  it("answers an empty board in plain sentences", () => {
    const a = answersFor([]);
    expect(a.summary?.answer).toBe("The board is empty.");
    expect(a.review?.answer).toBe("Nothing is waiting on review.");
    expect(a.next?.answer).toBe("Nothing is open.");
    expect(a.overdue?.answer).toBe("Nothing is overdue.");
    for (const answer of Object.values(a)) expect(answer.taskIds).toEqual([]);
  });

  it("summarizes a typical board, agreeing with the title row and Next up", () => {
    const tasks = [
      makeTask({
        number: 1,
        status: "todo",
        priority: "urgent",
        due_date: "2026-12-08",
        title: "Fix login",
      }),
      makeTask({ number: 2, status: "in_progress" }),
      makeTask({ number: 3, status: "in_review", title: "Review copy" }),
      makeTask({ number: 4, status: "done" }),
    ];
    const summary = boardSummary(tasks, today);
    const a = answersFor(tasks);
    expect(a.summary?.answer).toBe(
      `${String(summary.total)} tasks: 1 to do, 1 in progress, 1 in review, 1 done (${String(summary.percentComplete)}% complete). Most pressing: PB-1 Fix login, Urgent, overdue since Dec 8.`,
    );
    expect(a.summary?.taskIds).toEqual([nextUp(tasks).rows[0]?.id]);
    expect(a.review?.answer).toBe("1 task is waiting on review: PB-3 Review copy.");
    expect(a.overdue?.answer).toBe("1 task is overdue: PB-1 Fix login, due Dec 8.");
    expect(a.overdue?.taskIds.length).toBe(summary.overdue);
  });

  it("lists the next three as Next up orders them", () => {
    const tasks = [
      makeTask({ number: 1, priority: "low", title: "Low" }),
      makeTask({ number: 2, priority: "urgent", title: "Urgent" }),
      makeTask({ number: 3, priority: "high", title: "High", due_date: "2026-12-10" }),
      makeTask({ number: 4, priority: "normal", title: "Medium" }),
    ];
    const a = answersFor(tasks);
    expect(a.next?.taskIds).toEqual(nextUp(tasks, 3).rows.map((t) => t.id));
    expect(a.next?.answer).toBe(
      "Next: 1. PB-2 Urgent, Urgent. 2. PB-3 High, High, due Dec 10. 3. PB-4 Medium, Medium.",
    );
  });

  it("uses plurals and cuts long lists with and N more", () => {
    const late = Array.from({ length: 7 }, (_, i) =>
      makeTask({
        number: i + 1,
        title: `Late ${String(i + 1)}`,
        due_date: "2026-12-01",
        status: "in_review",
      }),
    );
    const a = answersFor(late);
    expect(a.overdue?.answer).toMatch(
      /^7 tasks are overdue: PB-1 Late 1, due Dec 1; .*; and 2 more\.$/,
    );
    expect(a.overdue?.taskIds).toHaveLength(7);
    expect(a.review?.answer).toMatch(/^7 tasks are waiting on review: .* and 2 more\.$/);
  });

  it("says everything is done when nothing is open", () => {
    const a = answersFor([makeTask({ status: "done" })]);
    expect(a.next?.answer).toBe("Nothing is open. Every task is done.");
    expect(a.summary?.answer).toBe(
      "1 task: 0 to do, 0 in progress, 0 in review, 1 done (100% complete).",
    );
  });
});

describe("searchTasks", () => {
  const tasks = [
    makeTask({ number: 14, title: "Write the README", status: "done", position: 1000 }),
    makeTask({ number: 3, title: "Readme links", status: "todo", position: 2000 }),
    makeTask({ number: 140, title: "Deploy", status: "todo", position: 1000 }),
    makeTask({ number: 7, title: "Spread the word", status: "in_progress", position: 1000 }),
  ];
  const numbers = (query: string, limit = 6) =>
    searchTasks(tasks, query, limit).map((t) => t.number);

  it("with no query gives the first tasks in board order", () => {
    expect(numbers("")).toEqual([140, 3, 7, 14]);
    expect(numbers("   ", 2)).toEqual([140, 3]);
  });

  it("matches titles ignoring case, those starting with the query first", () => {
    expect(numbers("readme")).toEqual([3, 14]);
    expect(numbers("READ")).toEqual([3, 7, 14]);
  });

  it("matches keys in any common form, exact key first", () => {
    for (const query of ["PB-14", "pb14", "pb 14", "#14", "14"]) expect(numbers(query)[0]).toBe(14);
    expect(numbers("14")).toEqual([14]);
    expect(numbers("PB-9")).toEqual([]);
  });

  it("respects the limit", () => {
    expect(numbers("e", 2)).toHaveLength(2);
    expect(numbers("e", 0)).toEqual([]);
  });
});
