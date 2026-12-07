import { needsRespace, respace } from "../../../lib/position";
import type { Subtask } from "../types";

/** One subtask's new position. */
export interface PositionUpdate {
  id: string;
  position: number;
}

/** Position order; the same position, the older first, then by id, so the order never flickers. */
export const byPosition = (a: Subtask, b: Subtask) =>
  a.position - b.position ||
  (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0) ||
  (a.id < b.id ? -1 : 1);

/**
 * The writes for moving subtask `id` of one task to `position`, worked out from `rows`, that
 * task's subtasks as this tab shows them. Usually one update: the moved row's position. When no
 * position is left between its new neighbours (the board's rule), the list is re-spaced 1000
 * apart: the moved row first, then every other row whose position changes. Only positions change,
 * and only of rows in `rows`.
 */
export function planSubtaskMove(
  rows: readonly Subtask[],
  id: string,
  position: number,
): PositionUpdate[] {
  const single = [{ id, position }];
  if (!rows.some((row) => row.id === id)) return single;
  const others = rows.filter((row) => row.id !== id).sort(byPosition);
  const found = others.findIndex((row) => row.position > position);
  const index = found === -1 ? others.length : found;
  const before = others[index - 1]?.position ?? null;
  const after = others[index]?.position ?? null;
  if (before !== position && !needsRespace(before, after)) return single;

  const ordered = [...others.slice(0, index), null, ...others.slice(index)];
  const positions = respace(ordered.length);
  const updates: PositionUpdate[] = [];
  ordered.forEach((row, i) => {
    const next = positions[i] ?? 0;
    if (row === null) updates.unshift({ id, position: next });
    else if (row.position !== next) updates.push({ id: row.id, position: next });
  });
  return updates;
}
