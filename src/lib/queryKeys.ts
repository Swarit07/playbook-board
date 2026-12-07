/** Every query key in the app comes from here, so invalidation and caching agree on names. */
export const queryKeys = {
  tasks: () => ["tasks"] as const,
  taskActivity: (taskId: string) => ["task", taskId, "activity"] as const,
  taskComments: (taskId: string) => ["task", taskId, "comments"] as const,
};
