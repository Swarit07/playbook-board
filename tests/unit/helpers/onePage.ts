/** A PostgREST-shaped answer, as the hand-made fakes return. */
interface Answer {
  data: unknown;
  error: { code: string; message: string } | null;
  status: number;
}

/**
 * The read chain of a paged list (`order`, `limit`, `abortSignal`, and `gt` after a page) for a
 * hand-made fake that answers every read in one page: the answer's rows, counted, so the reader
 * stops after it. For fakes that do not model the row cap; the fake server does.
 */
export function onePage(answer: () => Promise<Answer>) {
  const counted = () =>
    answer().then((result) => ({
      ...result,
      count: Array.isArray(result.data) ? result.data.length : null,
    }));
  const page = { limit: () => ({ abortSignal: counted }) };
  const chain = { order: () => page, gt: () => chain };
  return chain;
}
