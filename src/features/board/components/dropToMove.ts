import { positionBetween } from "../../../lib/position";
import type { Task, TaskStatus } from "./statuses";

export interface MoveTarget {
  status: TaskStatus;
  position: number;
}

/**
 * Turns a drop into the task's new status and position (architecture section 4).
 * `index` is where the card lands among the target column's other cards; past the end means
 * the bottom. A drop in the same place returns null, so nothing is written.
 */
export function dropToMove(
  columns: Readonly<Record<TaskStatus, readonly Task[]>>,
  id: string,
  status: TaskStatus,
  index: number,
): MoveTarget | null {
  const from = (Object.keys(columns) as TaskStatus[]).find((key) =>
    columns[key].some((task) => task.id === id),
  );
  if (!from) return null;

  const others = columns[status].filter((task) => task.id !== id);
  const at = Math.max(0, Math.min(index, others.length));
  if (from === status && columns[from].findIndex((task) => task.id === id) === at) return null;

  const before = others[at - 1]?.position ?? null;
  const after = others[at]?.position ?? null;
  return { status, position: positionBetween(before, after) };
}
