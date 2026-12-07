import { addDays, dueUrgency, type DueUrgency } from "../../lib/dates";
import { endOfWeek, matchesFilters, NO_FILTERS } from "../../lib/filters";
import type { Task } from "../board/data/types";

/** How far ahead the pane looks: today and the next fifteen days, as the mockup's axis runs. */
export const DUE_WINDOW_DAYS = 15;

export interface DueItem {
  task: Task;
  /** Days from today; negative when overdue. */
  days: number;
  urgency: DueUrgency;
}

export interface DueAheadNumbers {
  /** Open tasks due by the horizon, overdue included, earliest first. */
  items: DueItem[];
  count: number;
  /** As many as the "Due this week" filter shows. */
  thisWeek: number;
  weekEnd: string;
  horizon: string;
  next: DueItem | null;
}

const NO_LINKS = { assigneeIds: [], labelIds: [] };

function daysBetween(from: string, to: string): number {
  const at = (date: string) => {
    const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((at(to) - at(from)) / 86_400_000);
}

/**
 * The Due ahead pane's numbers. As in the mockup, overdue open tasks stay in, so nothing late
 * drops out of sight; Done tasks never appear. Ties on a date go by task number.
 */
export function dueAhead(tasks: readonly Task[], today: string): DueAheadNumbers {
  const horizon = addDays(today, DUE_WINDOW_DAYS);
  const items = tasks
    .flatMap((task): DueItem[] => {
      const due = task.due_date;
      if (!due || task.status === "done" || due > horizon) return [];
      return [{ task, days: daysBetween(today, due), urgency: dueUrgency(due, today, false) }];
    })
    .sort((a, b) => a.days - b.days || a.task.number - b.task.number);
  const thisWeek = tasks.filter((task) =>
    matchesFilters(task, NO_LINKS, { ...NO_FILTERS, quick: "due_this_week" }, today),
  ).length;
  return {
    items,
    count: items.length,
    thisWeek,
    weekEnd: endOfWeek(today),
    horizon,
    next: items[0] ?? null,
  };
}
