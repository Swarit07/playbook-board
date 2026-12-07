/*
 * Calendar dates as "YYYY-MM-DD" strings. A due date is a day, not an instant, so nothing here
 * goes through a time zone: days are counted on the calendar itself.
 */

export type DueUrgency = "overdue" | "today" | "soon" | "later";

/** "Soon" is up to this many days ahead (design system section 3). */
const SOON_DAYS = 3;
const DAY_MS = 86_400_000;

function parts(date: string): [number, number, number] {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return [year, month, day];
}

/** Days since the epoch for a calendar date. Date.UTC is used only as a day counter. */
function dayNumber(date: string): number {
  const [year, month, day] = parts(date);
  return Math.round(Date.UTC(year, month - 1, day) / DAY_MS);
}

function fromDayNumber(days: number): string {
  const date = new Date(days * DAY_MS);
  return [
    String(date.getUTCFullYear()).padStart(4, "0"),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

/** The viewer's local calendar date. */
export function todayLocal(now: Date = new Date()): string {
  return [
    String(now.getFullYear()).padStart(4, "0"),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

/** The calendar date `count` days after `date` (before, if negative). */
export function addDays(date: string, count: number): string {
  return fromDayNumber(dayNumber(date) + count);
}

/** Overdue, today, soon or later. A Done task has no urgency. */
export function dueUrgency(dueDate: string, today: string, done: boolean): DueUrgency {
  if (done) return "later";
  const days = dayNumber(dueDate) - dayNumber(today);
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  return days <= SOON_DAYS ? "soon" : "later";
}

const monthDay = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const monthDayYear = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/** "Today", "Dec 8", or "Jan 2, 2027" outside the current year. Shared by card and drawer. */
export function formatDueDate(dueDate: string, today: string): string {
  if (dueDate === today) return "Today";
  const [year, month, day] = parts(dueDate);
  // A UTC instant for the calendar day, formatted in UTC, so the day never shifts.
  const instant = new Date(Date.UTC(year, month - 1, day));
  return (year === parts(today)[0] ? monthDay : monthDayYear).format(instant);
}
