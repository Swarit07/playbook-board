import { QueryClient } from "@tanstack/react-query";
import { taskMutationKey, taskWriteScope } from "../features/board/data/mutationSupport";

/**
 * Reads retry once; writes never retry on their own, because a failed write rolls back and offers
 * Retry instead. In the "online" network mode both pause while the browser is offline and resume
 * on reconnect. Every mutation keyed under the task key joins the shared write scope from that key
 * alone, so a new task write cannot forget it.
 */
export function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: 1, networkMode: "online", refetchOnWindowFocus: false },
      mutations: { retry: 0, networkMode: "online" },
    },
  });
  client.setMutationDefaults(taskMutationKey, { scope: taskWriteScope });
  return client;
}
