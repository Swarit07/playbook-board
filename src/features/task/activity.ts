import { formatDay, isCalendarDate } from "../../lib/dates";
import { PRIORITIES } from "../board/components/statuses";
import type { ActivityRow } from "./types";

export interface ActivityNames {
  /** A stored status as its column name. */
  status: (id: string) => string;
}

type Detail = Record<string, unknown>;

const asDetail = (value: unknown): Detail =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Detail) : {};

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

const quoted = (value: string) => `“${value}”`;

const priorityName = (value: unknown) => {
  const stored = text(value);
  return stored && Object.hasOwn(PRIORITIES, stored) ? (PRIORITIES[stored]?.name ?? null) : null;
};

/** A due-date value: a calendar date, null for none, or undefined when malformed. */
const dueValue = (value: unknown): string | null | undefined => {
  if (value === null) return null;
  return typeof value === "string" && isCalendarDate(value) ? value : undefined;
};

function dueSentence(detail: Detail, year: number): string {
  const from = dueValue(detail.from);
  const to = dueValue(detail.to);
  if (from === undefined || to === undefined) return "Changed the due date";
  if (to === null) return "Cleared the due date";
  if (from === null) return `Set the due date to ${formatDay(to, year)}`;
  return `Moved the due date from ${formatDay(from, year)} to ${formatDay(to, year)}`;
}

/**
 * One activity row as a sentence ("Moved from To Do to In Progress"). Kinds and detail keys are
 * the ones the database triggers write. An unknown kind or a malformed detail gives a plainer
 * sentence, never a throw. The result is plain text: names and titles are never markup.
 */
export function describeActivity(row: ActivityRow, names: ActivityNames): string {
  const detail = asDetail(row.detail);
  const from = text(detail.from);
  const to = text(detail.to);
  const name = text(detail.name);
  const title = text(detail.title);
  const year = new Date(row.created_at).getFullYear();

  switch (row.kind) {
    case "created":
      return "Created the task";
    case "status_changed":
      return from && to
        ? `Moved from ${names.status(from)} to ${names.status(to)}`
        : "Changed the status";
    case "title_changed":
      return from && to ? `Renamed from ${quoted(from)} to ${quoted(to)}` : "Renamed the task";
    case "description_changed":
      return "Edited the description";
    case "priority_changed": {
      const before = priorityName(detail.from);
      const after = priorityName(detail.to);
      return before && after
        ? `Changed priority from ${before} to ${after}`
        : "Changed the priority";
    }
    case "due_date_changed":
      return dueSentence(detail, Number.isNaN(year) ? new Date().getFullYear() : year);
    case "assignee_added":
      return `Assigned ${name ?? "a team member"}`;
    case "assignee_removed":
      return `Unassigned ${name ?? "a team member"}`;
    case "label_added":
      return name ? `Added the label ${name}` : "Added a label";
    case "label_removed":
      return name ? `Removed the label ${name}` : "Removed a label";
    case "subtask_added":
      return title ? `Added the subtask ${quoted(title)}` : "Added a subtask";
    case "subtask_renamed":
      return from && to
        ? `Renamed the subtask ${quoted(from)} to ${quoted(to)}`
        : "Renamed a subtask";
    case "subtask_checked":
      return title ? `Checked off ${quoted(title)}` : "Checked off a subtask";
    case "subtask_unchecked":
      return title ? `Unchecked ${quoted(title)}` : "Unchecked a subtask";
    case "subtask_removed":
      return title ? `Removed the subtask ${quoted(title)}` : "Removed a subtask";
    default:
      return "Updated the task";
  }
}
