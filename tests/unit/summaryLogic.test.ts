import { describe, expect, it } from "vitest";
import { dueAhead, timelineLanes } from "../../src/features/summary/dueAhead";
import { nextUp } from "../../src/features/summary/nextUp";
import { openTasks } from "../../src/features/summary/openTasks";
import { treemapLayout } from "../../src/features/summary/treemap";
import { workByLabel } from "../../src/features/summary/workByLabel";
import { matchesFilters, NO_FILTERS, type BoardFilters } from "../../src/lib/filters";
import { boardSummary } from "../../src/lib/summary";
import { makeLabel } from "./helpers/people";
import { makeTask } from "./helpers/tasks";

const today = "2026-12-09"; // a Wednesday; the week ends Saturday Dec 12
// Local noon on a date, as an ISO instant, so the day holds in any time zone.
const createdOn = (date: string) => {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return new Date(y, m - 1, d, 12).toISOString();
};

describe("openTasks", () => {
  it("is empty-safe", () => {
    const result = openTasks([], today);
    expect(result).toMatchObject({ open: 0, done: 0, total: 0, percentComplete: 0 });
    expect(result.growth.map((point) => point.count)).toEqual([0, 0, 0, 0, 0]);
  });

  it("counts open as not Done and grows by creation day over the last five days", () => {
    const tasks = [
      makeTask({ status: "done", created_at: createdOn("2026-12-01") }),
      makeTask({ status: "todo", created_at: createdOn("2026-12-06") }),
      makeTask({ status: "in_review", created_at: createdOn("2026-12-08") }),
      makeTask({ status: "todo", created_at: createdOn("2026-12-09") }),
    ];
    const result = openTasks(tasks, today);
    expect(result).toMatchObject({ open: 3, done: 1, total: 4, percentComplete: 25 });
    expect(result.growth).toEqual([
      { date: "2026-12-05", count: 1 },
      { date: "2026-12-06", count: 2 },
      { date: "2026-12-07", count: 2 },
      { date: "2026-12-08", count: 3 },
      { date: "2026-12-09", count: 4 },
    ]);
  });
});

describe("dueAhead", () => {
  it("is empty-safe", () => {
    const result = dueAhead([], today);
    expect(result).toMatchObject({
      count: 0,
      thisWeek: 0,
      next: null,
      weekEnd: "2026-12-12",
      horizon: "2026-12-24",
    });
  });

  it("takes open tasks due by fifteen days out, overdue included, earliest first", () => {
    const tasks = [
      makeTask({ number: 5, due_date: "2026-12-24" }), // the last day in
      makeTask({ number: 6, due_date: "2026-12-25" }), // out
      makeTask({ number: 2, due_date: "2026-12-07" }), // overdue
      makeTask({ number: 3, due_date: "2026-12-09" }), // today
      makeTask({ number: 9, due_date: "2026-12-09" }), // a tie, ordered by number
      makeTask({ number: 4, due_date: "2026-12-11", status: "done" }), // Done: out
      makeTask({ number: 7, due_date: null }),
    ];
    const result = dueAhead(tasks, today);
    expect(result.items.map((item) => item.task.number)).toEqual([2, 3, 9, 5]);
    expect(result.items.map((item) => [item.days, item.urgency])).toEqual([
      [-2, "overdue"],
      [0, "today"],
      [0, "today"],
      [15, "later"],
    ]);
    expect(result.count).toBe(4);
    expect(result.thisWeek).toBe(2); // the "Due this week" filter: today through Saturday
    expect(result.next?.task.number).toBe(2);
  });

  it("crosses the year end", () => {
    const result = dueAhead([makeTask({ due_date: "2027-01-05" })], "2026-12-28");
    expect(result.weekEnd).toBe("2027-01-02");
    expect(result.items[0]?.days).toBe(8);
  });
});

describe("timelineLanes", () => {
  it("stacks marks closer than four days and reuses a lane once there is room", () => {
    const items = [-3, 0, 2, 4, 5, 9].map((days) => ({
      task: makeTask({}),
      days,
      urgency: "later" as const,
    }));
    // -3 sits at today: 0,0 collide; 2 too close to both; 4 fits lane 0 again; 5 fits lane 1; 9 lane 0.
    expect(timelineLanes(items)).toEqual([0, 1, 2, 0, 1, 0]);
    expect(timelineLanes([])).toEqual([]);
  });

  it("gives null to an item with no room in the lanes allowed, and keeps filling the others", () => {
    const items = [0, 0, 0, 0, 5].map((days) => ({
      task: makeTask({}),
      days,
      urgency: "later" as const,
    }));
    expect(timelineLanes(items, 2)).toEqual([0, 1, null, null, 0]);
    expect(timelineLanes(items, 1)).toEqual([0, null, null, null, 0]);
  });
});

describe("workByLabel", () => {
  const bug = makeLabel({ name: "Bug", color: "orange" });
  const web = makeLabel({ name: "Web", color: "blue" });
  const api = makeLabel({ name: "Api", color: "green" });
  const unused = makeLabel({ name: "Unused" });

  it("is empty-safe", () => {
    expect(workByLabel([], [bug], new Map())).toEqual({ total: 0, tiles: [] });
  });

  it("counts each label's tasks, busiest first, ties by name, the unlabeled last", () => {
    const tasks = [makeTask({}), makeTask({}), makeTask({}), makeTask({ status: "done" })];
    const links = new Map([
      [tasks[0]?.id ?? "", [bug.id, web.id]],
      [tasks[1]?.id ?? "", [web.id]],
      [tasks[2]?.id ?? "", [api.id]],
    ]);
    const result = workByLabel(tasks, [bug, web, api, unused], links);
    expect(result.total).toBe(4);
    expect(result.tiles.map((tile) => [tile.name, tile.count, tile.percent])).toEqual([
      ["Web", 2, 50],
      ["Api", 1, 25],
      ["Bug", 1, 25],
      ["No label", 1, 25],
    ]);
    expect(result.tiles.at(-1)?.labelId).toBeNull();
  });

  it("ignores links to labels that no longer exist", () => {
    const task = makeTask({});
    const result = workByLabel([task], [bug], new Map([[task.id, ["gone"]]]));
    expect(result.tiles.map((tile) => tile.name)).toEqual(["No label"]);
  });
});

describe("treemapLayout", () => {
  const tiles = [5, 3, 2, 2, 1].map((count, i) => ({ key: String(i), count }));

  it("fills the box without overlap, areas proportional to counts", () => {
    const rects = treemapLayout(tiles, 300, 200);
    const area = rects.reduce((sum, rect) => sum + rect.w * rect.h, 0);
    expect(area).toBeCloseTo(300 * 200, 6);
    for (const [i, rect] of rects.entries()) {
      expect(rect.w * rect.h).toBeCloseTo(((tiles[i]?.count ?? 0) / 13) * 300 * 200, 6);
      for (const other of rects.slice(i + 1)) {
        const apart =
          rect.x + rect.w <= other.x + 1e-9 ||
          other.x + other.w <= rect.x + 1e-9 ||
          rect.y + rect.h <= other.y + 1e-9 ||
          other.y + other.h <= rect.y + 1e-9;
        expect(apart).toBe(true);
      }
    }
  });

  it("is stable for the same input and handles none or one", () => {
    expect(treemapLayout(tiles, 100, 100)).toEqual(treemapLayout(tiles, 100, 100));
    expect(treemapLayout([], 100, 100)).toEqual([]);
    expect(treemapLayout([{ key: "a", count: 4 }], 100, 50)).toEqual([
      { key: "a", x: 0, y: 0, w: 100, h: 50 },
    ]);
  });
});

describe("nextUp", () => {
  it("orders open tasks by priority, then due date with none last, then number; caps with a count", () => {
    const tasks = [
      makeTask({ number: 1, priority: "low", due_date: "2026-12-10" }),
      makeTask({ number: 2, priority: "urgent", due_date: null }),
      makeTask({ number: 3, priority: "urgent", due_date: "2026-12-20" }),
      makeTask({ number: 4, priority: "high", due_date: "2026-12-10" }),
      makeTask({ number: 5, priority: "normal", due_date: "2026-12-10" }),
      makeTask({ number: 6, priority: "normal", due_date: "2026-12-10" }),
      makeTask({ number: 7, priority: "urgent", status: "done" }),
    ];
    const result = nextUp(tasks, 5);
    expect(result.rows.map((task) => task.number)).toEqual([3, 2, 4, 5, 6]);
    expect(result.more).toBe(1);
    expect(nextUp([], 5)).toEqual({ rows: [], more: 0 });
  });
});

describe("pane numbers agree with the board", () => {
  it("a label tile and Due ahead's week count equal the filters on the same tasks", () => {
    const bug = makeLabel({ name: "Bug" });
    const tasks = [
      makeTask({ due_date: "2026-12-10" }),
      makeTask({ due_date: "2026-12-12", status: "done" }),
      makeTask({ due_date: "2026-12-08" }),
      makeTask({ due_date: "2026-12-11" }),
    ];
    const links = new Map(tasks.slice(0, 3).map((task) => [task.id, [bug.id]]));
    const linksOf = (id: string) => ({ assigneeIds: [], labelIds: links.get(id) ?? [] });
    const filtered = (filters: Partial<BoardFilters>) =>
      tasks.filter((task) =>
        matchesFilters(task, linksOf(task.id), { ...NO_FILTERS, ...filters }, today),
      ).length;
    const tile = workByLabel(tasks, [bug], links).tiles.find((t) => t.labelId === bug.id);
    expect(tile?.count).toBe(filtered({ labelIds: [bug.id] }));
    expect(dueAhead(tasks, today).thisWeek).toBe(filtered({ quick: "due_this_week" }));
  });

  it("open, done and percent equal boardSummary on the same tasks", () => {
    const tasks = [
      makeTask({ status: "done" }),
      makeTask({ status: "todo", due_date: "2026-12-01" }),
      makeTask({ status: "in_progress" }),
    ];
    const summary = boardSummary(tasks, today);
    const open = openTasks(tasks, today);
    expect(open.total).toBe(summary.total);
    expect(open.done).toBe(summary.done);
    expect(open.percentComplete).toBe(summary.percentComplete);
    expect(open.open).toBe(summary.total - summary.done);
  });
});
