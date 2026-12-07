import { QueryClient } from "@tanstack/react-query";

/**
 * Reads retry once; writes never retry on their own, because a failed write rolls back and offers
 * Retry instead. In the "online" network mode both pause while the browser is offline and resume
 * on reconnect.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: 1, networkMode: "online", refetchOnWindowFocus: false },
      mutations: { retry: 0, networkMode: "online" },
    },
  });
}
