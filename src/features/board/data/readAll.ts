import { withDeadline } from "../../../lib/withDeadline";
import { assertOk, classifyDataError, describeDataError } from "./errors";
import type { BoardLoadError } from "./types";

/** Rows asked for per request: the API's default max rows. */
export const PAGE_SIZE = 1000;

/** Past this many pages (20,000 rows) a read fails instead of going on. */
export const MAX_PAGES = 20;

/** A table with more rows than one read will load. Retry cannot help. */
export class TooManyRowsError extends Error {
  constructor() {
    super("More rows than one read loads");
    this.name = "TooManyRowsError";
  }
}

interface PageResponse<T> {
  data: T[] | null;
  error: { code?: string } | null;
  status: number;
  count: number | null;
}

/** The select options for a page: an exact count on the first one only. */
export const countFirst = (first: boolean) => (first ? { count: "exact" as const } : {});

/** The key of a row in a table keyed by its id. */
export const byId = <T extends { id: string | number }>(row: T): T["id"] => row.id;

/** Two keys in the order Postgres sorts uuids and ISO times: by code unit. */
export const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** A join row's key: its task, then its member or label. */
export type JoinKey = readonly [taskId: string, refId: string];

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

/**
 * The filter for the join rows after `key`, in (task, member or label) order. Only ids go into
 * it, and only ids shaped as uuids, so nothing a row holds can change the filter's meaning.
 */
export function afterJoinKey([taskId, refId]: JoinKey, refColumn: string): string {
  if (!UUID.test(taskId) || !UUID.test(refId)) throw new Error("A join row's key is not a uuid");
  return `task_id.gt.${taskId},and(task_id.eq.${taskId},${refColumn}.gt.${refId})`;
}

/**
 * Reads every row of a query, never a silently cut list. Pages are ordered by a key that is
 * unique and never changes (the id, or a join table's primary key), and each one asks for the
 * rows after the key of the last row of the page before (keyset), so a row deleted meanwhile
 * cannot shift a later page past one it should have held. The first page also asks for the total.
 * Paging stops at an empty page, or at a short one once the total is in: a short page alone is
 * not taken as the end, since the server may return fewer rows per request than were asked for.
 * Without a total, only an empty page ends the read.
 * A failed page fails the whole read, and past {@link MAX_PAGES} the read fails rather than loop.
 *
 * Each page has the write deadline, so a page that never answers fails the read like a lost
 * connection, and also stops when `signal` (the query's) aborts, so a cancelled fetch ends its
 * request rather than leaving it to finish unheard.
 *
 * `page(after, first, signal)` sends one request: rows with a key after `after` (all when null),
 * ordered by that key, at most {@link PAGE_SIZE}, with an exact count when `first`, aborted by
 * `signal`. `keyOf` gives a row's key. Rows come back in key order; a caller wanting another order
 * sorts them.
 */
export async function readAll<T, K>(
  page: (after: K | null, first: boolean, signal: AbortSignal) => PromiseLike<PageResponse<T>>,
  keyOf: (row: T) => K,
  signal?: AbortSignal,
): Promise<T[]> {
  const rows: T[] = [];
  let total = 0;
  for (let n = 0; n < MAX_PAGES; n++) {
    const last = rows.at(-1);
    const after = last === undefined ? null : keyOf(last);
    const response = await withDeadline((deadline) =>
      page(after, n === 0, signal ? eitherAborts(signal, deadline) : deadline),
    );
    assertOk(response);
    const data = response.data ?? [];
    if (n === 0) total = response.count ?? Number.POSITIVE_INFINITY;
    rows.push(...data);
    if (data.length === 0 || (data.length < PAGE_SIZE && rows.length >= total)) return rows;
  }
  throw new TooManyRowsError();
}

/**
 * A board list's failed read in fixed copy: `tooMany` past the ceiling, where Retry cannot help,
 * otherwise the board's load copy for the kind of failure.
 */
export function describeLoadError(error: unknown, tooMany: string): BoardLoadError {
  if (error instanceof TooManyRowsError) return { kind: "unknown", message: tooMany };
  const kind = classifyDataError(error, navigator.onLine);
  return { kind, message: describeDataError("load", kind) };
}

/** A signal that aborts as soon as either of two does. */
function eitherAborts(a: AbortSignal, b: AbortSignal): AbortSignal {
  if (a.aborted) return a;
  if (b.aborted) return b;
  const controller = new AbortController();
  const abort = () => {
    controller.abort();
  };
  a.addEventListener("abort", abort, { once: true });
  b.addEventListener("abort", abort, { once: true });
  return controller.signal;
}
