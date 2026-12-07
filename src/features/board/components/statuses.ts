import type { Database } from "../../../types/database";

export type Task = Database["public"]["Tables"]["tasks"]["Row"];
export type TaskStatus = "todo" | "in_progress" | "in_review" | "done";

export interface StatusInfo {
  id: TaskStatus;
  name: string;
  /** The status square's color, a token. */
  color: string;
}

/** The board's columns, in order. The first is "To Do" (docs/decisions.md, departures). */
export const STATUSES: readonly StatusInfo[] = [
  { id: "todo", name: "To Do", color: "var(--status-todo)" },
  { id: "in_progress", name: "In Progress", color: "var(--status-in-progress)" },
  { id: "in_review", name: "In Review", color: "var(--status-in-review)" },
  { id: "done", name: "Done", color: "var(--status-done)" },
];

export interface PriorityInfo {
  name: string;
  /** Lit bars of three. */
  bars: 1 | 2 | 3;
  urgent: boolean;
}

/** Stored values and their display (D10: `normal` shows as "Medium"). */
const MEDIUM: PriorityInfo = { name: "Medium", bars: 2, urgent: false };

export const PRIORITIES: Readonly<Record<string, PriorityInfo>> = {
  low: { name: "Low", bars: 1, urgent: false },
  normal: MEDIUM,
  high: { name: "High", bars: 3, urgent: false },
  urgent: { name: "Urgent", bars: 3, urgent: true },
};

/** An unknown stored value reads as Medium rather than breaking the card. */
export const priorityOf = (value: string): PriorityInfo => PRIORITIES[value] ?? MEDIUM;

/** Groups tasks by status, each column sorted by position. Tasks with an unknown status are left out. */
export function groupByStatus(tasks: readonly Task[]): Record<TaskStatus, Task[]> {
  const groups: Record<TaskStatus, Task[]> = { todo: [], in_progress: [], in_review: [], done: [] };
  for (const task of tasks) {
    if (task.status in groups) groups[task.status as TaskStatus].push(task);
  }
  for (const list of Object.values(groups)) list.sort((a, b) => a.position - b.position);
  return groups;
}

/** Drop-target ids for the column wells, kept apart from task ids. */
const COLUMN_PREFIX = "column:";
export const columnDropId = (status: TaskStatus) => `${COLUMN_PREFIX}${status}`;
export function statusOfDropId(id: string): TaskStatus | null {
  if (!id.startsWith(COLUMN_PREFIX)) return null;
  const status = id.slice(COLUMN_PREFIX.length);
  return STATUSES.some((info) => info.id === status) ? (status as TaskStatus) : null;
}
