import { describe, expect, it } from "vitest";
import { exactTime, relativeTime } from "../../src/lib/dates";

// Built from local parts, so the tests hold in any time zone.
const local = (...parts: [number, number, number, number?, number?, number?]) => {
  const [year, month, day, hours = 0, minutes = 0, seconds = 0] = parts;
  return new Date(year, month, day, hours, minutes, seconds);
};
const now = local(2026, 11, 7, 15, 30, 0); // Dec 7, 2026, 3:30 PM
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

describe("relativeTime", () => {
  it.each([
    [0, "Just now"],
    [59 * SECOND, "Just now"],
    [60 * SECOND, "1 minute ago"],
    [59 * MINUTE + 59 * SECOND, "59 minutes ago"],
    [HOUR, "1 hour ago"],
    [23 * HOUR + 59 * MINUTE, "23 hours ago"],
  ])("%i ms ago → %s", (ms, expected) => {
    expect(relativeTime(ago(ms), now)).toBe(expected);
  });

  it("says Yesterday for the day before, a day count within the week, then the date", () => {
    expect(relativeTime(local(2026, 11, 6, 9).toISOString(), now)).toBe("Yesterday");
    expect(relativeTime(local(2026, 11, 5, 23).toISOString(), now)).toBe("2 days ago");
    expect(relativeTime(local(2026, 11, 1, 12).toISOString(), now)).toBe("6 days ago");
    expect(relativeTime(local(2026, 10, 30, 12).toISOString(), now)).toBe("Nov 30");
    expect(relativeTime(local(2025, 11, 30, 12).toISOString(), now)).toBe("Dec 30, 2025");
  });

  it("an hour count wins over Yesterday inside 24 hours", () => {
    const lateLastNight = local(2026, 11, 7, 1, 0);
    expect(relativeTime(local(2026, 11, 6, 23, 0).toISOString(), lateLastNight)).toBe(
      "2 hours ago",
    );
  });

  it("treats a time a little in the future, from clock skew, as just now", () => {
    expect(relativeTime(ago(-30 * SECOND), now)).toBe("Just now");
    expect(relativeTime(ago(-2 * HOUR), now)).toBe("Just now");
  });

  it("does not throw on a malformed time", () => {
    expect(relativeTime("not a time", now)).toBe("");
    expect(exactTime("not a time")).toBe("");
  });
});

describe("exactTime", () => {
  it("gives the full local date and time", () => {
    expect(exactTime(local(2026, 11, 7, 15, 5).toISOString())).toBe("Dec 7, 2026, 3:05 PM");
  });
});
