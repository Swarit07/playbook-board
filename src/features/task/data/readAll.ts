import { withDeadline } from "../../../lib/withDeadline";
import { assertOk } from "../../board/data/errors";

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

/**
 * Reads every row of a query, never a silently cut list. Pages are ordered by id, and each one
 * asks for the rows after the last id of the page before (keyset), so a row deleted meanwhile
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
 * `page(after, first, signal)` sends one request: rows with id after `after` (all when null),
 * ordered by id, at most {@link PAGE_SIZE}, with an exact count when `first`, aborted by `signal`.
 */
export async function readAll<T extends { id: string | number }>(
  page: (
    after: T["id"] | null,
    first: boolean,
    signal: AbortSignal,
  ) => PromiseLike<PageResponse<T>>,
  signal?: AbortSignal,
): Promise<T[]> {
  const rows: T[] = [];
  let total = 0;
  for (let n = 0; n < MAX_PAGES; n++) {
    const after = rows.at(-1)?.id ?? null;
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
