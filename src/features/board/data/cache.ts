import { needsRespace, respace, sortByPosition } from "../../../lib/position";
import type { MoveTaskInput } from "./schemas";
import type { Task, TaskStatus } from "./types";

/** One row's change: the moved card carries its status, the cards re-spaced around it do not. */
export interface PositionUpdate {
  id: string;
  status?: TaskStatus;
  position: number;
}

/**
 * The rows a move writes. Normally one: the card's new status and position. When the card lands
 * in a gap too small for another midpoint (or on a neighbour's exact position), the whole target
 * column is re-spaced 1000 apart, the moved card first and then every other card whose position
 * changes.
 */
export function planMove(tasks: readonly Task[], input: MoveTaskInput): PositionUpdate[] {
  const { id, status, position } = input;
  const single = [{ id, status, position }];
  if (!tasks.some((task) => task.id === id)) return single;

  const column = sortByPosition(tasks.filter((task) => task.status === status && task.id !== id));
  const found = column.findIndex((task) => task.position > position);
  const index = found === -1 ? column.length : found;
  const before = column[index - 1]?.position ?? null;
  const after = column[index]?.position ?? null;
  if (before !== position && !needsRespace(before, after)) return single;

  const orderedIds = [
    ...column.slice(0, index).map((t) => t.id),
    id,
    ...column.slice(index).map((t) => t.id),
  ];
  const positions = respace(orderedIds.length);
  const updates: PositionUpdate[] = [];
  orderedIds.forEach((taskId, i) => {
    const next = positions[i] ?? 0;
    if (taskId === id) updates.unshift({ id, status, position: next });
    else if (column.find((task) => task.id === taskId)?.position !== next) {
      updates.push({ id: taskId, position: next });
    }
  });
  return updates;
}

/** The cached tasks with a move's updates applied. */
export function applyPositionUpdates(
  tasks: readonly Task[],
  updates: readonly PositionUpdate[],
): Task[] {
  const byId = new Map(updates.map((update) => [update.id, update]));
  return tasks.map((task) => {
    const update = byId.get(task.id);
    if (!update) return task;
    return { ...task, position: update.position, status: update.status ?? task.status };
  });
}
