import { describe, expect, it } from "vitest";
import { dropToMove } from "../../src/features/board/components/dropToMove";
import { groupByStatus } from "../../src/features/board/components/statuses";
import { makeTask } from "./helpers/tasks";

const a = makeTask({ id: "a", status: "todo", position: 1000 });
const b = makeTask({ id: "b", status: "todo", position: 2000 });
const c = makeTask({ id: "c", status: "todo", position: 3000 });
const x = makeTask({ id: "x", status: "in_progress", position: 500 });
const y = makeTask({ id: "y", status: "in_progress", position: 900 });
const columns = groupByStatus([a, b, c, x, y]);

describe("dropToMove (architecture section 4)", () => {
  it("into an empty column: 1000", () => {
    expect(dropToMove(columns, "a", "done", 0)).toEqual({ status: "done", position: 1000 });
  });

  it("at the top: the first card's position minus 1000", () => {
    expect(dropToMove(columns, "a", "in_progress", 0)).toEqual({
      status: "in_progress",
      position: 500 - 1000,
    });
  });

  it("at the bottom: the last card's position plus 1000", () => {
    expect(dropToMove(columns, "a", "in_progress", 2)).toEqual({
      status: "in_progress",
      position: 900 + 1000,
    });
  });

  it("between two cards: the midpoint", () => {
    expect(dropToMove(columns, "a", "in_progress", 1)).toEqual({
      status: "in_progress",
      position: 700,
    });
  });

  it("reorders within a column, ignoring the moving card's own slot", () => {
    expect(dropToMove(columns, "a", "todo", 2)).toEqual({ status: "todo", position: 4000 });
    expect(dropToMove(columns, "c", "todo", 0)).toEqual({ status: "todo", position: 0 });
    expect(dropToMove(columns, "c", "todo", 1)).toEqual({ status: "todo", position: 1500 });
  });

  it("returns null for a drop in the same place", () => {
    expect(dropToMove(columns, "a", "todo", 0)).toBeNull();
    expect(dropToMove(columns, "b", "todo", 1)).toBeNull();
    expect(dropToMove(columns, "c", "todo", 2)).toBeNull();
  });

  it("returns null for the only card dropped back into its own column", () => {
    const alone = groupByStatus([makeTask({ id: "solo", status: "done" })]);
    expect(dropToMove(alone, "solo", "done", 0)).toBeNull();
  });

  it("clamps an index past the end to the bottom", () => {
    expect(dropToMove(columns, "a", "in_progress", 99)).toEqual({
      status: "in_progress",
      position: 1900,
    });
  });

  it("returns null for an unknown task", () => {
    expect(dropToMove(columns, "missing", "done", 0)).toBeNull();
  });
});
