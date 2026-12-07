import { describe, expect, it } from "vitest";
import { positionInFullColumn } from "../../src/features/board/filteredDrop";
import type { Task } from "../../src/features/board/data/types";

const task = (id: string, status: Task["status"], position: number): Task => ({
  id,
  user_id: "guest",
  number: 1,
  title: id,
  description: null,
  status,
  priority: "normal",
  due_date: null,
  position,
  created_at: "",
  updated_at: "",
});

// To Do: A, then H (hidden by the filter), then B. X is moving in from another column.
const A = task("a", "todo", 1000);
const H = task("h", "todo", 2000);
const B = task("b", "todo", 3000);
const X = task("x", "in_progress", 1000);
const all = [A, H, B, X];
const shown = [A, B, X];

describe("positionInFullColumn", () => {
  it("puts a card dropped below a shown card directly below it, ahead of hidden ones", () => {
    // Among the shown cards, between A and B is their midpoint, which is H's place.
    expect(positionInFullColumn(all, shown, "x", "todo", 2000)).toBe(1500);
  });

  it("puts a card dropped at the top directly above the first shown card", () => {
    const G = task("g", "todo", 500);
    expect(positionInFullColumn([G, ...all], shown, "x", "todo", 0)).toBe(750);
  });

  it("puts a card dropped below the last shown card directly below it", () => {
    const Z = task("z", "todo", 4000);
    expect(positionInFullColumn([...all, Z], shown, "x", "todo", 4000)).toBe(3500);
  });

  it("puts a card dropped into a column with nothing shown at its bottom", () => {
    expect(positionInFullColumn(all, [X], "x", "todo", 1000)).toBe(4000);
  });

  it("leaves the position alone when nothing in the column is hidden", () => {
    expect(positionInFullColumn([A, B, X], [A, B, X], "x", "todo", 2000)).toBe(2000);
  });
});
