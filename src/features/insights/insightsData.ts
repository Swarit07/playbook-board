import { groupByStatus, priorityOf, STATUSES } from "../board/components/statuses";
import type { Task, TaskStatus } from "../board/data/types";
import { dueUrgency, type DueUrgency } from "../../lib/dates";
import { boardSummary } from "../../lib/summary";

export interface FlowColumn {
  status: TaskStatus;
  name: string;
  count: number;
}

/** Tasks per column in board order, and the largest count, which sets the bars' scale. */
export function flow(tasks: readonly Task[]): { columns: FlowColumn[]; max: number } {
  const groups = groupByStatus(tasks);
  const columns = STATUSES.map(({ id, name }) => ({
    status: id,
    name,
    count: groups[id].length,
  }));
  return { columns, max: Math.max(0, ...columns.map((column) => column.count)) };
}

export interface CompletionNumbers {
  /** A whole number, as the board's summary rounds it. */
  percent: number;
  done: number;
  total: number;
  open: number;
  /** Open tasks marked High or Urgent. */
  hot: number;
}

const isHot = (task: Task) => task.priority === "high" || task.priority === "urgent";

/** Completion over the whole board: the board summary's numbers, plus what is still open. */
export function completion(tasks: readonly Task[], today: string): CompletionNumbers {
  const summary = boardSummary(tasks, today);
  const open = tasks.filter((task) => task.status !== "done");
  return {
    percent: summary.percentComplete,
    done: summary.done,
    total: summary.total,
    open: open.length,
    hot: open.filter(isHot).length,
  };
}

/** Rows Due next shows. The mockup lists four; five matches the board's Next up. */
export const DUE_NEXT_LIMIT = 5;

export interface DueRow {
  task: Task;
  urgency: DueUrgency;
}

/**
 * Open tasks with a due date, earliest first, ties by task number; overdue ones lead. The
 * first `limit`, and how many more there are.
 */
export function dueNext(
  tasks: readonly Task[],
  today: string,
  limit = DUE_NEXT_LIMIT,
): { rows: DueRow[]; more: number } {
  const dated = tasks
    .filter((task) => task.status !== "done" && task.due_date)
    .sort((a, b) => {
      const ad = a.due_date ?? "";
      const bd = b.due_date ?? "";
      if (ad !== bd) return ad < bd ? -1 : 1;
      return a.number - b.number;
    });
  return {
    rows: dated.slice(0, limit).map((task) => ({
      task,
      urgency: dueUrgency(task.due_date ?? today, today, false),
    })),
    more: Math.max(0, dated.length - limit),
  };
}

export type PriorityKey = "urgent" | "high" | "normal" | "low";

export interface PrioritySlice {
  priority: PriorityKey;
  name: string;
  count: number;
  /** Of open tasks, a whole number. */
  percent: number;
}

const MIX_ORDER: readonly PriorityKey[] = ["urgent", "high", "normal", "low"];

/** Open tasks by priority, Urgent first. An unknown stored value counts as Medium, as cards show it. */
export function priorityMix(tasks: readonly Task[]): { open: number; slices: PrioritySlice[] } {
  const open = tasks.filter((task) => task.status !== "done");
  const counts = new Map<PriorityKey, number>();
  for (const task of open) {
    const key = MIX_ORDER.includes(task.priority as PriorityKey)
      ? (task.priority as PriorityKey)
      : "normal";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const slices = MIX_ORDER.map((priority) => {
    const count = counts.get(priority) ?? 0;
    return {
      priority,
      name: priorityOf(priority).name,
      count,
      percent: open.length ? Math.round((count / open.length) * 100) : 0,
    };
  });
  return { open: open.length, slices };
}
