import { STATUSES } from "../board/components/statuses";
import type { Task } from "../board/data/types";

/** "PB-14", "pb14", "pb 14", "#14" or "14": the task number asked for, if the query is a key. */
function keyNumber(query: string): number | null {
  const match = /^(?:pb[\s-]?|#)?(\d+)$/i.exec(query);
  return match?.[1] ? Number(match[1]) : null;
}

const statusIndex = (status: string) => {
  const index = STATUSES.findIndex((info) => info.id === status);
  return index < 0 ? STATUSES.length : index;
};

/** Board order: column by column, then position. */
const byBoard = (a: Task, b: Task) =>
  statusIndex(a.status) - statusIndex(b.status) || a.position - b.position;

/**
 * Tasks for the command menu. No query gives the first tasks in board order, as the mockup
 * lists them. Otherwise an exact key comes first, then titles starting with the query, then
 * titles containing it, ignoring case; each group in board order.
 */
export function searchTasks(tasks: readonly Task[], query: string, limit: number): Task[] {
  if (limit <= 0) return [];
  const sorted = [...tasks].sort(byBoard);
  const wanted = query.trim().toLocaleLowerCase();
  if (!wanted) return sorted.slice(0, limit);
  const number = keyNumber(wanted);
  const rank = (task: Task): number => {
    if (number !== null && task.number === number) return 0;
    const title = task.title.toLocaleLowerCase();
    if (title.startsWith(wanted)) return 1;
    return title.includes(wanted) ? 2 : -1;
  };
  return sorted
    .map((task) => ({ task, rank: rank(task) }))
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((entry) => entry.task);
}
