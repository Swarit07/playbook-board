import { needsRespace, positionBetween, respace } from "../../../lib/position";
import type { Subtask } from "../types";

/** One subtask's new position. */
export interface PositionUpdate {
  id: string;
  position: number;
}

/** What a subtask's place in its list depends on. */
export type Placed = Pick<Subtask, "id" | "position" | "created_at">;

/** Position order; the same position, the older first, then by id, so the order never flickers. */
export const byPosition = (a: Placed, b: Placed) =>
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

/** Where a moved row sits in its list: its neighbours (null at an end) and its index. */
export interface Place {
  before: string | null;
  after: string | null;
  index: number;
}

/** The place of row `id` in `rows`, one task's subtasks. */
export function placeOf(rows: readonly Placed[], id: string): Place {
  const sorted = [...rows].sort(byPosition);
  const index = Math.max(
    0,
    sorted.findIndex((row) => row.id === id),
  );
  return {
    before: sorted[index - 1]?.id ?? null,
    after: sorted[index + 1]?.id ?? null,
    index,
  };
}

/**
 * A position for row `id` back at `place`, worked out from `rows` as they are now, so a Retry
 * keeps the order the person chose even if the numbers changed meanwhile: between the same
 * neighbours while both are still there and in that order, otherwise at the same index.
 */
export function positionAtPlace(rows: readonly Placed[], id: string, place: Place): number {
  const others = rows.filter((row) => row.id !== id).sort(byPosition);
  const before = place.before === null ? -1 : others.findIndex((row) => row.id === place.before);
  const after =
    place.after === null ? others.length : others.findIndex((row) => row.id === place.after);
  const neighbours =
    (place.before === null || before >= 0) &&
    (place.after === null || after >= 0) &&
    before < after;
  const [left, right] = neighbours
    ? [before, after]
    : [Math.min(place.index, others.length) - 1, Math.min(place.index, others.length)];
  return positionBetween(others[left]?.position ?? null, others[right]?.position ?? null);
}

/** The ids of `rows`, one task's subtasks, in list order. */
export const orderOf = (rows: readonly Placed[]): string[] =>
  [...rows].sort(byPosition).map((row) => row.id);

/** One row's place in its task's list, at one moment: its number and the ids in list order. */
export interface Spot {
  position: number | null;
  order: readonly string[];
}

/**
 * Where row `id` sits in `saved`, the list as the server holds it, named against spots this tab
 * knows: "to", where a move put it; "from", any spot it was moved from by this tab's chain of
 * unsettled moves of it (see retryCheck.ts); otherwise "elsewhere". Neighbours count only rows in
 * every list, so a row added or deleted elsewhere does not move this row. A row is at "to" only
 * when it has that spot's neighbours: its number alone can land while the rest of a re-space
 * failed. It is at a "from" spot with that spot's number (a neighbour moved, not this row) or its
 * neighbours (a re-space elsewhere keeps the order but not the numbers).
 */
export function savedPlace(
  saved: readonly Placed[],
  id: string,
  from: readonly Spot[],
  to: Spot,
): "from" | "to" | "elsewhere" {
  const savedOrder = orderOf(saved);
  const orders = [...from.map((spot) => spot.order), to.order];
  const known = new Set(savedOrder.filter((row) => orders.every((order) => order.includes(row))));
  const neighbours = (order: readonly string[]) => {
    const kept = order.filter((row) => row === id || known.has(row));
    const index = kept.indexOf(id);
    return `${kept[index - 1] ?? ""}|${kept[index + 1] ?? ""}`;
  };
  const position = saved.find((row) => row.id === id)?.position;
  const now = neighbours(savedOrder);
  const placed = (spot: Spot) => now === neighbours(spot.order);
  if (placed(to)) return "to";
  if (from.some((spot) => position === spot.position || placed(spot))) return "from";
  return "elsewhere";
}
