/*
 * The Insights widget order, kept per guest in localStorage (docs/decisions.md D17). The stored
 * value is only a JSON array of widget ids. It is read as untrusted, and storage that is missing,
 * blocked or full never stops the page: the order then lives in memory alone.
 */

export type WidgetId = "flow" | "completion" | "by_label" | "due_next" | "priority_mix" | "session";

export const DEFAULT_ORDER: readonly WidgetId[] = [
  "flow",
  "completion",
  "by_label",
  "due_next",
  "priority_mix",
  "session",
];

/** A stored value longer than this is not an order of six ids; it is not parsed. */
const MAX_STORED_LENGTH = 1024;

const isWidgetId = (value: unknown): value is WidgetId =>
  typeof value === "string" && (DEFAULT_ORDER as readonly string[]).includes(value);

/**
 * The saved order. Unknown ids are dropped, duplicates keep their first place, and missing
 * widgets are appended in default order. Anything unreadable gives the default. Never throws.
 */
export function readOrder(storage: Storage | null, key: string): WidgetId[] {
  let parsed: unknown = null;
  try {
    const raw = storage?.getItem(key) ?? null;
    if (raw !== null && raw.length <= MAX_STORED_LENGTH) parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const saved = Array.isArray(parsed) ? parsed.filter(isWidgetId) : [];
  const order = [...new Set(saved)];
  for (const id of DEFAULT_ORDER) if (!order.includes(id)) order.push(id);
  return order;
}

/** Saves the order. Without storage, or when it refuses, it quietly does nothing. */
export function writeOrder(storage: Storage | null, key: string, order: readonly WidgetId[]): void {
  try {
    storage?.setItem(key, JSON.stringify(order));
  } catch {
    // Blocked or full: the order stays in memory for this visit.
  }
}

/** Forgets the saved order, so the default applies. Quiet on failure, like writeOrder. */
export function clearOrder(storage: Storage | null, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    // Nothing to do: the default already shows.
  }
}
