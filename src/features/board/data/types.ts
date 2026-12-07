import type { Database } from "../../../types/database";
import type { DataErrorKind } from "./errors";

export const TASK_STATUSES = ["todo", "in_progress", "in_review", "done"] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

export type Task = Database["public"]["Tables"]["tasks"]["Row"];

/** An optimistic task carries this until the database assigns its number. */
export const NO_NUMBER_YET = 0;

/** Whether the database has assigned the task its number (shown as PB-<number>). */
export function hasNumber(task: Pick<Task, "number">): boolean {
  return task.number !== NO_NUMBER_YET;
}

export interface BoardLoadError {
  kind: DataErrorKind;
  /** Human copy, safe to show. Never a raw database message. */
  message: string;
}
