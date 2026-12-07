/** Every query key in the app comes from here, so invalidation and caching agree on names. */
export const queryKeys = {
  tasks: () => ["tasks"] as const,
  taskActivity: (taskId: string) => ["task", taskId, "activity"] as const,
  taskComments: (taskId: string) => ["task", taskId, "comments"] as const,
  members: () => ["members"] as const,
  labels: () => ["labels"] as const,
  /** Every task's assignees: the task_assignees table, loaded whole. */
  taskAssignees: () => ["task-assignees"] as const,
  /** Every task's labels: the task_labels table, loaded whole. */
  taskLabels: () => ["task-labels"] as const,
  /** Every task's subtasks: the subtasks table, loaded whole. */
  subtasks: () => ["subtasks"] as const,
};
