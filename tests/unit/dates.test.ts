import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  dayOfWeek,
  dueUrgency,
  formatDueDate,
  formatLongDate,
  formatMonth,
  monthDays,
  todayLocal,
} from "../../src/lib/dates";

const today = "2026-12-07";

describe("dueUrgency (design system section 3)", () => {
  it.each([
    ["2026-12-06", "overdue"], // yesterday
    ["2025-12-31", "overdue"],
    ["2026-12-07", "today"],
    ["2026-12-08", "soon"], // +1
    ["2026-12-10", "soon"], // +3
    ["2026-12-11", "later"], // +4
    ["2027-03-01", "later"],
  ] as const)("%s is %s", (due, expected) => {
    expect(dueUrgency(due, today, false)).toBe(expected);
  });

  it("never marks a Done task overdue, due today or soon", () => {
    for (const due of ["2026-12-01", "2026-12-07", "2026-12-09", "2027-01-01"]) {
      expect(dueUrgency(due, today, true)).toBe("later");
    }
  });

  it("counts across a month end", () => {
    expect(dueUrgency("2027-02-03", "2027-01-31", false)).toBe("soon");
    expect(dueUrgency("2027-02-04", "2027-01-31", false)).toBe("later");
    expect(dueUrgency("2027-01-31", "2027-02-01", false)).toBe("overdue");
  });

  it("counts across a year end", () => {
    expect(dueUrgency("2027-01-03", "2026-12-31", false)).toBe("soon");
    expect(dueUrgency("2026-12-31", "2027-01-01", false)).toBe("overdue");
  });

  it("counts across a leap day", () => {
    expect(dueUrgency("2028-03-02", "2028-02-28", false)).toBe("soon");
    expect(dueUrgency("2028-03-03", "2028-02-28", false)).toBe("later");
  });
});

describe("todayLocal", () => {
  it("uses the local calendar date late in the evening", () => {
    expect(todayLocal(new Date(2026, 11, 7, 23, 59, 59))).toBe("2026-12-07");
  });

  it("uses the local calendar date just after midnight", () => {
    expect(todayLocal(new Date(2027, 0, 1, 0, 0, 1))).toBe("2027-01-01");
  });

  it("pads month and day", () => {
    expect(todayLocal(new Date(2027, 2, 5, 12))).toBe("2027-03-05");
  });
});

describe("addDays", () => {
  it("moves across month and year ends without time zones", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addDays("2026-12-07", 7)).toBe("2026-12-14");
  });
});

describe("formatDueDate", () => {
  it("says Today for today", () => {
    expect(formatDueDate("2026-12-07", today)).toBe("Today");
  });

  it("shows a short month and day this year", () => {
    expect(formatDueDate("2026-12-08", today)).toBe("Dec 8");
    expect(formatDueDate("2026-01-01", today)).toBe("Jan 1");
  });

  it("adds the year for another year", () => {
    expect(formatDueDate("2027-01-02", today)).toBe("Jan 2, 2027");
  });

  it("does not shift the day for a date at the very start of a month", () => {
    expect(formatDueDate("2026-03-01", today)).toBe("Mar 1");
  });
});

describe("calendar helpers", () => {
  it("knows the weekday, Sunday first", () => {
    expect(dayOfWeek("2026-12-06")).toBe(0); // a Sunday
    expect(dayOfWeek("2026-12-07")).toBe(1);
    expect(dayOfWeek("2027-01-01")).toBe(5);
  });

  it("adds months and keeps the day inside the month", () => {
    expect(addMonths("2026-12-07", 1)).toBe("2027-01-07");
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-03-31", -1)).toBe("2028-02-29");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
  });

  it("lists a month's days", () => {
    expect(monthDays("2027-02-10")).toHaveLength(28);
    expect(monthDays("2028-02-10")).toHaveLength(29);
    expect(monthDays("2026-12-25")[0]).toBe("2026-12-01");
    expect(monthDays("2026-12-25").at(-1)).toBe("2026-12-31");
  });

  it("names the month and the long date", () => {
    expect(formatMonth("2026-12-07")).toBe("December 2026");
    expect(formatLongDate("2026-12-08")).toBe("Tuesday, December 8, 2026");
  });
});
