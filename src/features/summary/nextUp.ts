import type { Task } from "../board/data/types";

/** Rows the Next up table shows, as the mockup does five. */
export const NEXT_UP_LIMIT = 5;

const RANK: Readonly<Record<string, number>> = { urgent: 0, high: 1, normal: 2, low: 3 };
const rank = (priority: string) => RANK[priority] ?? RANK.normal ?? 2;

/**
 * Open tasks in the mockup's order: priority first, then the earliest due date, undated last;
 * ties by task number. The first `limit`, and how many more there are.
 */
export function nextUp(
  tasks: readonly Task[],
  limit = NEXT_UP_LIMIT,
): { rows: Task[]; more: number } {
  const open = tasks
    .filter((task) => task.status !== "done")
    .sort((a, b) => {
      const byPriority = rank(a.priority) - rank(b.priority);
      if (byPriority) return byPriority;
      if (a.due_date !== b.due_date) {
        if (!a.due_date) return 1;
        if (!b.due_date) return -1;
        return a.due_date < b.due_date ? -1 : 1;
      }
      return a.number - b.number;
    });
  return { rows: open.slice(0, limit), more: Math.max(0, open.length - limit) };
}
