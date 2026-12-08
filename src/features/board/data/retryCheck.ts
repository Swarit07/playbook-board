/*
 * A Retry of a field write checks the server first, so a Retry pressed long after its failure
 * cannot put an old value over one saved since, here or in another tab. The rule is the same for
 * every field: read the row by id, then, field by field, send again only where the server still
 * holds a value the failed change was made from. A field changed elsewhere stays as it is, and the
 * person is told; another field of the row changing does not matter.
 *
 * "Made from" covers a chain of this tab's own edits: an edit made while an earlier edit of the
 * same field was still out starts from that edit's unsaved value, and if both fail the server
 * still holds the value from before the first. So each edit counts every value the edits still
 * out when it started were made from, and its own (`editChains`).
 */

/** Said when a Retry finds the field was changed elsewhere since the change was made. */
export const CHANGED_ELSEWHERE = "This was changed elsewhere, so your change was not saved.";

type Values<F extends string> = Partial<Record<F, unknown>>;

/** One edit in a chain: the value it was made from, and the edits still out when it started. */
interface Link<T> {
  values: T[];
  earlier: Link<T>[];
}

/** One edit's place in its field's chain of this tab's unsettled edits. */
export interface ChainedEdit<T = unknown> {
  /** Records the value the edit was made from, once it is known. */
  from: (value: T) => void;
  /** Every value the field may still hold on the server if nothing else changed it. */
  values: () => T[];
  /** The edit settled: edits started from now on no longer count it. Safe to call twice. */
  settle: () => void;
}

function collect<T>(link: Link<T>, seen: Set<Link<T>>): T[] {
  if (seen.has(link)) return [];
  seen.add(link);
  return [...link.earlier.flatMap((earlier) => collect(earlier, seen)), ...link.values];
}

/**
 * The chains of one kind of edit, by field key. Each edit started links to the edits of the same
 * key still unsettled, by reference, so a value one of them records later still counts.
 */
export function editChains<T = unknown>(): (key: string) => ChainedEdit<T> {
  const open = new Map<string, Set<Link<T>>>();
  return (key) => {
    const edits = open.get(key) ?? new Set<Link<T>>();
    open.set(key, edits);
    const link: Link<T> = { values: [], earlier: [...edits] };
    edits.add(link);
    return {
      from: (value) => {
        link.values.push(value);
      },
      values: () => collect(link, new Set()),
      settle: () => {
        edits.delete(link);
        if (edits.size === 0 && open.get(key) === edits) open.delete(key);
      },
    };
  };
}

export interface RetryCheck<F extends string, V extends Values<F> = Values<F>> {
  /** Reads the row's fields now, by id: null when the row is gone. Never sends field text. */
  read: () => Promise<V | null>;
  /** The fields the failed change wrote, as still current in this tab. */
  fields: readonly F[];
  /** Each field's values the change was made from: its own, and its chain's (`editChains`). */
  from: Partial<Record<F, readonly unknown[]>>;
  /** Each field's value the change was sending. */
  to: Values<F>;
  /** Sends the change again for these fields, under the write's own stale-attempt checks. */
  send: (fields: F[]) => void;
  /** Shows the server's values of these fields, under the same checks. */
  show: (server: V, fields: F[]) => void;
  /**
   * Says that these fields were changed elsewhere: a notice, with no Retry, unless this tab has
   * edited them again since, which the caller checks.
   */
  changed: (fields: F[]) => void;
  /** The row is gone: the write's own "no longer exists" path. */
  gone: () => void;
  /** The read failed: nothing is sent, and the failure is said again with its Retry. */
  failed: (error: unknown) => void;
}

/**
 * Runs a Retry's check. Field by field: the server already holds the value the change was sending
 * (a save that timed out but landed), so that value is shown and nothing is sent; it still holds a
 * value the change was made from, so the change is sent again; or it holds something else, so
 * that value is shown, nothing is sent for the field, and `changed` says so. The read and the
 * write are separate requests: a change saved elsewhere in between is still overwritten.
 */
export async function retryAfterCheck<F extends string, V extends Values<F> = Values<F>>(
  check: RetryCheck<F, V>,
): Promise<void> {
  let server: V | null;
  try {
    server = await check.read();
  } catch (error) {
    check.failed(error);
    return;
  }
  if (server === null) {
    check.gone();
    return;
  }
  const row = server;
  const saved = (field: F) => row[field] === check.to[field];
  const same = check.fields.filter(
    (field) => !saved(field) && (check.from[field] ?? []).includes(row[field]),
  );
  const other = check.fields.filter((field) => !same.includes(field));
  const changed = other.filter((field) => !saved(field));
  if (other.length > 0) check.show(row, other);
  if (same.length > 0) check.send(same);
  if (changed.length > 0) check.changed(changed);
}
