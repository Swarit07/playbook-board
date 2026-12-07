import type { Task } from "../features/board/data/types";
import { addDays, dayOfWeek } from "./dates";

export type QuickFilter = "all" | "urgent_high" | "due_this_week";

export interface BoardFilters {
  /** "Filter by title", as typed. Matching trims it and ignores case. */
  text: string;
  quick: QuickFilter;
  /** Any of these assignees. */
  assigneeIds: string[];
  /** Any of these labels. */
  labelIds: string[];
  /**
   * Only these tasks: a quick answer's "Show these tasks", as a snapshot. Left out, like an empty
   * list, when not narrowing by task. Ids that no longer exist match nothing.
   */
  taskIds?: string[];
}

export const NO_FILTERS: BoardFilters = { text: "", quick: "all", assigneeIds: [], labelIds: [] };

/** The longest title search kept from a URL: a title's own limit. */
export const TEXT_MAX = 200;
/** The most assignee or label ids kept from a URL. */
const IDS_MAX = 50;

/** Short, stable query parameter names. */
const PARAM = { text: "q", quick: "f", assignees: "a", labels: "l", tasks: "t" } as const;

/** Quick filters as they appear in the URL. */
const QUICK_IN_URL: Readonly<Record<Exclude<QuickFilter, "all">, string>> = {
  urgent_high: "urgent",
  due_this_week: "week",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// eslint-disable-next-line no-control-regex -- control characters are exactly what is removed
const CONTROL = /[\u0000-\u001f\u007f]/g;

export function isFiltering(filters: BoardFilters): boolean {
  return (
    filters.text.trim() !== "" ||
    filters.quick !== "all" ||
    filters.assigneeIds.length > 0 ||
    filters.labelIds.length > 0 ||
    (filters.taskIds?.length ?? 0) > 0
  );
}

/** The last day of `date`'s week. Weeks run Sunday to Saturday, as the date picker shows them. */
export const endOfWeek = (date: string) => addDays(date, 6 - dayOfWeek(date));

const anyOf = (wanted: readonly string[], has: readonly string[]) =>
  wanted.length === 0 || wanted.some((id) => has.includes(id));

/**
 * Whether a task stays on the board. Each filter narrows it and they combine with AND. The two
 * quick filters leave Done tasks out, as the mockup does: they point at work still to do.
 */
export function matchesFilters(
  task: Task,
  links: { assigneeIds: readonly string[]; labelIds: readonly string[] },
  filters: BoardFilters,
  today: string,
): boolean {
  const taskIds = filters.taskIds ?? [];
  if (taskIds.length > 0 && !taskIds.includes(task.id)) return false;

  const query = filters.text.trim().toLocaleLowerCase();
  if (query && !task.title.toLocaleLowerCase().includes(query)) return false;

  const open = task.status !== "done";
  if (
    filters.quick === "urgent_high" &&
    !(open && (task.priority === "urgent" || task.priority === "high"))
  )
    return false;
  if (filters.quick === "due_this_week") {
    const due = task.due_date;
    // Calendar dates as "YYYY-MM-DD" compare correctly as strings.
    if (!open || !due || due < today || due > endOfWeek(today)) return false;
  }

  return anyOf(filters.assigneeIds, links.assigneeIds) && anyOf(filters.labelIds, links.labelIds);
}

function readIds(raw: string | null): string[] {
  if (!raw) return [];
  const ids: string[] = [];
  for (const part of raw.split(",")) {
    const id = part.trim().toLowerCase();
    if (UUID.test(id) && !ids.includes(id)) ids.push(id);
    if (ids.length === IDS_MAX) break;
  }
  return ids;
}

function readQuick(raw: string | null): QuickFilter {
  for (const [quick, value] of Object.entries(QUICK_IN_URL)) {
    if (value === raw) return quick as QuickFilter;
  }
  return "all";
}

/**
 * Filters from the URL, which anyone can edit: unknown values are dropped, ids must be UUIDs,
 * text is capped and loses control characters, and a repeated parameter counts once. Never
 * throws.
 */
export function filtersFromSearch(params: URLSearchParams): BoardFilters {
  const text = Array.from((params.get(PARAM.text) ?? "").replace(CONTROL, ""))
    .slice(0, TEXT_MAX)
    .join("");
  const taskIds = readIds(params.get(PARAM.tasks));
  return {
    text,
    quick: readQuick(params.get(PARAM.quick)),
    assigneeIds: readIds(params.get(PARAM.assignees)),
    labelIds: readIds(params.get(PARAM.labels)),
    ...(taskIds.length > 0 ? { taskIds } : {}),
  };
}

/** `base` with the filters written in and defaults left out; other parameters are kept. */
export function filtersToSearch(filters: BoardFilters, base: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams(base);
  for (const name of Object.values(PARAM)) params.delete(name);
  if (filters.text) params.set(PARAM.text, filters.text);
  if (filters.quick !== "all") params.set(PARAM.quick, QUICK_IN_URL[filters.quick]);
  if (filters.assigneeIds.length > 0) params.set(PARAM.assignees, filters.assigneeIds.join(","));
  if (filters.labelIds.length > 0) params.set(PARAM.labels, filters.labelIds.join(","));
  if (filters.taskIds?.length) params.set(PARAM.tasks, filters.taskIds.join(","));
  return params;
}
