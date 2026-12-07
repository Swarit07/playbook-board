import { addDays, todayLocal } from "../../lib/dates";
import { boardSummary } from "../../lib/summary";
import type { Task } from "../board/data/types";

/** Days in the "Tasks on the board" line, ending today, as the mockup shows five. */
export const GROWTH_DAYS = 5;

export interface OpenTasksNumbers {
  /** Not Done, as the mockup counts open work. */
  open: number;
  done: number;
  total: number;
  percentComplete: number;
  /** Tasks on the board at the end of each day: those created on or before it. */
  growth: { date: string; count: number }[];
}

/** The Open tasks pane's numbers; the totals come from boardSummary, so they match the title row. */
export function openTasks(tasks: readonly Task[], today: string): OpenTasksNumbers {
  const { total, done, percentComplete } = boardSummary(tasks, today);
  const createdDays = tasks.map((task) => todayLocal(new Date(task.created_at)));
  const growth = Array.from({ length: GROWTH_DAYS }, (_, index) => {
    const date = addDays(today, index - (GROWTH_DAYS - 1));
    return { date, count: createdDays.filter((day) => day <= date).length };
  });
  return { open: total - done, done, total, percentComplete, growth };
}
