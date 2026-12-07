import type { Task } from "../board/data/types";
import type { Label } from "../labels/types";

export interface LabelTile {
  /** null for the tile of tasks without a label. */
  labelId: string | null;
  name: string;
  color: string;
  count: number;
  /** Of all tasks, a whole number. A task with two labels counts in both. */
  percent: number;
}

export const NO_LABEL_NAME = "No label";

/**
 * Tasks per label over the whole board, Done included, as the mockup counts them. Busiest
 * first, ties by name; labels with no tasks are left out; tasks without a label get one
 * neutral tile, last.
 */
export function workByLabel(
  tasks: readonly Task[],
  labels: readonly Label[],
  taskLabels: ReadonlyMap<string, readonly string[]>,
): { total: number; tiles: LabelTile[] } {
  const total = tasks.length;
  const known = new Set(labels.map((label) => label.id));
  const counts = new Map<string, number>();
  let unlabeled = 0;
  for (const task of tasks) {
    const ids = (taskLabels.get(task.id) ?? []).filter((id) => known.has(id));
    if (ids.length === 0) unlabeled += 1;
    for (const id of new Set(ids)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const percent = (count: number) => (total ? Math.round((count / total) * 100) : 0);
  const tiles: LabelTile[] = labels
    .filter((label) => (counts.get(label.id) ?? 0) > 0)
    .map((label) => {
      const count = counts.get(label.id) ?? 0;
      return {
        labelId: label.id,
        name: label.name,
        color: label.color,
        count,
        percent: percent(count),
      };
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  if (unlabeled > 0) {
    tiles.push({
      labelId: null,
      name: NO_LABEL_NAME,
      color: "",
      count: unlabeled,
      percent: percent(unlabeled),
    });
  }
  return { total, tiles };
}
