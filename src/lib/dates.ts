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

/** 0 for Sunday through 6 for Saturday. Day zero of the count, 1970-01-01, was a Thursday. */
export function dayOfWeek(date: string): number {
  return (((dayNumber(date) + 4) % 7) + 7) % 7;
}

/** Every date of `date`'s month, in order. */
export function monthDays(date: string): string[] {
  const [year, month] = parts(date);
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const first = Date.UTC(year, month - 1, 1) / DAY_MS;
  return Array.from({ length: count }, (_, index) => fromDayNumber(first + index));
}

/** The same day `count` months later, pulled back to the month's last day where needed. */
export function addMonths(date: string, count: number): string {
  const [year, month, day] = parts(date);
  const target = new Date(Date.UTC(year, month - 1 + count, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return fromDayNumber(Math.round(target.getTime() / DAY_MS));
}

const monthYear = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const longDate = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const instantOf = (date: string) => {
  const [year, month, day] = parts(date);
  return new Date(Date.UTC(year, month - 1, day));
};

/** "December 2026". */
export const formatMonth = (date: string) => monthYear.format(instantOf(date));

/** "Tuesday, December 8, 2026", for screen readers. */
export const formatLongDate = (date: string) => longDate.format(instantOf(date));

/** "Dec 9" in `year`, "Jan 4, 2027" in any other year. Never "Today": for history. */
export function formatDay(date: string, year: number): string {
  const [dateYear] = parts(date);
  return (dateYear === year ? monthDay : monthDayYear).format(instantOf(date));
}

/** Whether a string is a real "YYYY-MM-DD" calendar date. */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return fromDayNumber(dayNumber(value)) === value;
}

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const WEEK_DAYS = 7;

const plural = (count: number, unit: string) =>
  `${String(count)} ${unit}${count === 1 ? "" : "s"} ago`;

/**
 * When something happened, said the short way: "Just now", "5 minutes ago", "3 hours ago",
 * "Yesterday", "4 days ago", then the date. A time ahead of `now`, from clock skew, is "Just
 * now". A malformed time gives an empty string.
 */
export function relativeTime(iso: string, now: Date): string {
  const then = new Date(iso);
  const elapsed = now.getTime() - then.getTime();
  if (Number.isNaN(elapsed)) return "";
  if (elapsed < MINUTE_MS) return "Just now";
  if (elapsed < HOUR_MS) return plural(Math.floor(elapsed / MINUTE_MS), "minute");
  if (elapsed < DAY_MS) return plural(Math.floor(elapsed / HOUR_MS), "hour");
  const days = dayNumber(todayLocal(now)) - dayNumber(todayLocal(then));
  if (days <= 1) return "Yesterday";
  if (days < WEEK_DAYS) return plural(days, "day");
  return formatDay(todayLocal(then), now.getFullYear());
}

const exact = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

/** "Dec 7, 2026, 3:05 PM" in the viewer's time zone, or "" for a malformed time. */
export function exactTime(iso: string): string {
  const then = new Date(iso);
  return Number.isNaN(then.getTime()) ? "" : exact.format(then);
}
