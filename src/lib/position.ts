/** Distance between neighbours when a card goes to either end of a column, or after a re-space. */
export const POSITION_STEP = 1000;

/** Below this gap a midpoint can no longer be told apart reliably, so the column is re-spaced. */
const MIN_GAP = 1e-6;

/**
 * The position for a card dropped between `before` and `after` (null at either end of a column).
 * An empty column starts at 1000, the top is 1000 below the first card, the bottom 1000 above the
 * last, and anything else is the midpoint.
 */
export function positionBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return POSITION_STEP;
  if (before === null) return (after ?? 0) - POSITION_STEP;
  if (after === null) return before + POSITION_STEP;
  return before + (after - before) / 2;
}

/** Whether the gap between two neighbours is too small for another midpoint. */
export function needsRespace(before: number | null, after: number | null): boolean {
  if (before === null || after === null) return false;
  return after - before < MIN_GAP;
}

/** Fresh positions for a column of `count` cards: 1000, 2000, 3000, and so on. */
export function respace(count: number): number[] {
  return Array.from({ length: count }, (_, index) => (index + 1) * POSITION_STEP);
}

/** A copy of `items` in column order. */
export function sortByPosition<T extends { position: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.position - b.position);
}
