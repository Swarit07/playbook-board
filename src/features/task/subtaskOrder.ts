import { positionBetween } from "../../lib/position";

interface Positioned {
  id: string;
  position: number;
}

/** A copy sorted by position, the order the list shows. */
export const inOrder = <T extends Positioned>(items: readonly T[]): T[] =>
  [...items].sort((a, b) => a.position - b.position);

/** `ids` with `id` moved to `index`. */
export function moveId(ids: readonly string[], id: string, index: number): string[] {
  const rest = ids.filter((other) => other !== id);
  rest.splice(index, 0, id);
  return rest;
}

/**
 * The position for `id` moved to `index` of the sorted list, strictly between its new
 * neighbors; null when it stays where it is or isn't in the list.
 */
export function positionAt(
  sorted: readonly Positioned[],
  id: string,
  index: number,
): number | null {
  const from = sorted.findIndex((item) => item.id === id);
  if (from < 0 || from === index) return null;
  const rest = sorted.filter((item) => item.id !== id);
  const before = rest[index - 1]?.position ?? null;
  const after = rest[index]?.position ?? null;
  return positionBetween(before, after);
}
