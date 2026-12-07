import type { Task } from "../features/board/data/types";
import { dueUrgency } from "./dates";

export interface BoardSummaryNumbers {
  total: number;
  done: number;
  /** Past their due date and not Done. */
  overdue: number;
  /** A whole number; 0 for an empty board. */
  percentComplete: number;
}

/** The title row's numbers for the tasks given. */
export function boardSummary(tasks: readonly Task[], today: string): BoardSummaryNumbers {
  let done = 0;
  let overdue = 0;
  for (const task of tasks) {
    const isDone = task.status === "done";
    if (isDone) done += 1;
    if (task.due_date && dueUrgency(task.due_date, today, isDone) === "overdue") overdue += 1;
  }
  const total = tasks.length;
  return { total, done, overdue, percentComplete: total ? Math.round((done / total) * 100) : 0 };
}
