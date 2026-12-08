/*
 * A Retry of a field write checks the server first, so a Retry pressed long after its failure
 * cannot put an old value over one saved since, here or in another tab. The rule is the same for
 * every field: read the row by id, then, field by field, send again only where the server still
 * holds the value the failed change was made from. A field changed elsewhere stays as it is, and
 * the person is told; another field of the row changing does not matter.
 */

/** Said when a Retry finds the field was changed elsewhere since the change was made. */
export const CHANGED_ELSEWHERE = "This was changed elsewhere, so your change was not saved.";

type Values<F extends string> = Partial<Record<F, unknown>>;

export interface RetryCheck<F extends string, V extends Values<F> = Values<F>> {
  /** Reads the row's fields now, by id: null when the row is gone. Never sends field text. */
  read: () => Promise<V | null>;
  /** The fields the failed change wrote, as still current in this tab. */
  fields: readonly F[];
  /** Each field's value when the change was made. */
  from: Values<F>;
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
 * Runs a Retry's check. Field by field: the server still holds the value the change was made from,
 * so the change is sent again; it already holds the value the change was sending (a save that
 * timed out but landed), so that value is shown and nothing is sent; or it holds something else,
 * so that value is shown, nothing is sent for the field, and `changed` says so. The read and the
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
  const same = check.fields.filter((field) => row[field] === check.from[field]);
  const other = check.fields.filter((field) => !same.includes(field));
  const changed = other.filter((field) => row[field] !== check.to[field]);
  if (other.length > 0) check.show(row, other);
  if (same.length > 0) check.send(same);
  if (changed.length > 0) check.changed(changed);
}
