/**
 * Whether a task has its key yet. An optimistic row arrives with `number: 0` until the saved
 * row replaces it (D11); only a positive whole number is a real key.
 */
export function hasTaskKey(number: number | null | undefined): number is number {
  return typeof number === "number" && Number.isInteger(number) && number > 0;
}
