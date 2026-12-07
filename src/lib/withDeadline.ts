/**
 * How long a write may wait for an answer. Writes are sent one after another, so a request that
 * never answers would hold every later write back while the page looks saved; past this it is
 * abandoned and reported like a lost connection, with Retry.
 */
export const WRITE_TIMEOUT_MS = 15_000;

/**
 * Sends one request with a signal that aborts it after {@link WRITE_TIMEOUT_MS}. postgrest-js
 * answers an aborted request with status 0 and no code, which reads as "offline". The timer
 * starts when the request is sent and is cleared however the request ends.
 */
export async function withDeadline<T>(send: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, WRITE_TIMEOUT_MS);
  try {
    return await send(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}
