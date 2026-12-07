import { positionBetween, sortByPosition } from "../../lib/position";
import type { Task, TaskStatus } from "./data/types";

/**
 * A drop's position, worked out among the cards on screen, placed in the full column instead.
 * The card goes directly below the shown card it was dropped under (directly above the first
 * shown card when dropped at the top, at the bottom when nothing in the column is shown), so
 * tasks hidden by a filter keep their order around it once the filter is cleared.
 */
export function positionInFullColumn(
  all: readonly Task[],
  shown: readonly Task[],
  id: string,
  status: TaskStatus,
  position: number,
): number {
  const inColumn = (task: Task) => task.status === status && task.id !== id;
  const full = sortByPosition(all.filter(inColumn));
  const visible = sortByPosition(shown.filter(inColumn));
  if (visible.length === full.length) return position;

  const above = visible.filter((task) => task.position < position).at(-1);
  if (above) {
    const index = full.findIndex((task) => task.id === above.id);
    return positionBetween(above.position, full[index + 1]?.position ?? null);
  }
  const below = visible[0];
  if (below) {
    const index = full.findIndex((task) => task.id === below.id);
    return positionBetween(full[index - 1]?.position ?? null, below.position);
  }
  return positionBetween(full.at(-1)?.position ?? null, null);
}
