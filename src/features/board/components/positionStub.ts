/**
 * Temporary stand-in for `positionBetween` from `src/lib/position.ts`, with the same
 * signature. Replaced by the real import when the board is wired to data.
 */
export function positionBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return 1000;
  if (before === null) return (after ?? 0) - 1000;
  if (after === null) return before + 1000;
  return (before + after) / 2;
}
