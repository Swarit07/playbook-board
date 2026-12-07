import { describe, expect, it } from "vitest";
import { SAMPLE_TASKS, sampleRows } from "../../src/features/board/sampleBoard";
import { dueUrgency } from "../../src/lib/dates";

const today = "2026-12-07";
const STATUSES = ["todo", "in_progress", "in_review", "done"];
const PRIORITIES = ["low", "normal", "high", "urgent"];

describe("sample board", () => {
  const rows = sampleRows(today);

  it("has about ten tasks in every column", () => {
    expect(rows.length).toBeGreaterThanOrEqual(8);
    expect(rows.length).toBeLessThanOrEqual(12);
    expect(rows).toHaveLength(SAMPLE_TASKS.length);
    for (const status of STATUSES) {
      expect(rows.filter((row) => row.status === status).length).toBeGreaterThan(0);
    }
  });

  it("orders each column with strictly increasing positions from 1000", () => {
    for (const status of STATUSES) {
      const positions = rows.filter((row) => row.status === status).map((row) => row.position);
      expect(positions[0]).toBe(1000);
      positions.slice(1).forEach((position, index) => {
        expect(position).toBeGreaterThan(positions[index] ?? Infinity);
      });
    }
  });

  it("shows every due-date state on cards that aren't Done", () => {
    const open = rows.filter((row) => row.status !== "done");
    const urgencies = open.map((row) =>
      row.due_date ? dueUrgency(row.due_date, today, false) : "none",
    );
    for (const urgency of ["overdue", "today", "soon", "later", "none"]) {
      expect(urgencies).toContain(urgency);
    }
  });

  it("dates every task from the given day", () => {
    const overdue = rows.find(
      (row) =>
        row.due_date &&
        row.status !== "done" &&
        dueUrgency(row.due_date, today, false) === "overdue",
    );
    expect(overdue?.due_date && overdue.due_date < today).toBe(true);
    expect(sampleRows("2027-03-01").some((row) => row.due_date === "2027-03-01")).toBe(true);
  });

  it("uses a spread of valid priorities and statuses", () => {
    expect(new Set(rows.map((row) => row.priority)).size).toBe(PRIORITIES.length);
    for (const row of rows) {
      expect(PRIORITIES).toContain(row.priority);
      expect(STATUSES).toContain(row.status);
    }
  });

  it("gives every task a unique id, fresh each call", () => {
    const ids = rows.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    const again = sampleRows(today).map((row) => row.id);
    expect(ids.some((id) => again.includes(id))).toBe(false);
  });

  it("keeps titles between 1 and 200 characters", () => {
    for (const row of rows) {
      expect(row.title.trim().length).toBeGreaterThan(0);
      expect(row.title.length).toBeLessThanOrEqual(200);
    }
  });
});
