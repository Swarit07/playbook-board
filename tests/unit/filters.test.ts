import { describe, expect, it } from "vitest";
import {
  endOfWeek,
  filtersFromSearch,
  filtersToSearch,
  isFiltering,
  matchesFilters,
  NO_FILTERS,
  TEXT_MAX,
  type BoardFilters,
} from "../../src/lib/filters";
import { makeTask } from "./helpers/tasks";

const today = "2026-12-09"; // a Wednesday
const A = "0b6f2a3e-1c4d-4e5f-8a9b-0c1d2e3f4a5b";
const B = "1c7e3b4f-2d5e-4f60-9bac-1d2e3f4a5b6c";
const L = "2d8f4c50-3e6f-4071-8cbd-2e3f4a5b6c7d";
const none: { assigneeIds: string[]; labelIds: string[] } = { assigneeIds: [], labelIds: [] };
const with_ = (filters: Partial<BoardFilters>): BoardFilters => ({ ...NO_FILTERS, ...filters });

describe("isFiltering", () => {
  it("is false only for the defaults and blank text", () => {
    expect(isFiltering(NO_FILTERS)).toBe(false);
    expect(isFiltering(with_({ text: "   " }))).toBe(false);
    expect(isFiltering(with_({ text: "x" }))).toBe(true);
    expect(isFiltering(with_({ quick: "urgent_high" }))).toBe(true);
    expect(isFiltering(with_({ assigneeIds: [A] }))).toBe(true);
    expect(isFiltering(with_({ labelIds: [L] }))).toBe(true);
  });
});

describe("matchesFilters", () => {
  const match = (task = makeTask({}), filters: Partial<BoardFilters> = {}, links = none) =>
    matchesFilters(task, links, with_(filters), today);

  it("matches everything with no filters", () => {
    expect(match()).toBe(true);
  });

  it("text: title only, case-insensitive and trimmed", () => {
    const task = makeTask({ title: "Write the README" });
    expect(match(task, { text: "  readme " })).toBe(true);
    expect(match(task, { text: "WRITE" })).toBe(true);
    expect(match(task, { text: "deploy" })).toBe(false);
    expect(match(makeTask({ title: "x", description: "readme" }), { text: "readme" })).toBe(false);
  });

  it("Urgent and high: by priority, leaving Done out", () => {
    const quick = { quick: "urgent_high" as const };
    expect(match(makeTask({ priority: "urgent" }), quick)).toBe(true);
    expect(match(makeTask({ priority: "high" }), quick)).toBe(true);
    expect(match(makeTask({ priority: "normal" }), quick)).toBe(false);
    expect(match(makeTask({ priority: "low" }), quick)).toBe(false);
    expect(match(makeTask({ priority: "urgent", status: "done" }), quick)).toBe(false);
  });

  it("Due this week: today through Saturday, leaving Done and overdue out", () => {
    const quick = { quick: "due_this_week" as const };
    const due = (due_date: string | null, status = "todo") =>
      match(makeTask({ due_date, status }), quick);
    expect(due("2026-12-09")).toBe(true); // today
    expect(due("2026-12-12")).toBe(true); // Saturday, the week's last day
    expect(due("2026-12-13")).toBe(false); // Sunday starts the next week
    expect(due("2026-12-08")).toBe(false); // overdue
    expect(due(null)).toBe(false);
    expect(due("2026-12-10", "done")).toBe(false);
  });

  it("weeks start on Sunday and cross the year end", () => {
    expect(endOfWeek("2026-12-06")).toBe("2026-12-12"); // a Sunday
    expect(endOfWeek("2026-12-12")).toBe("2026-12-12"); // a Saturday
    expect(endOfWeek("2026-12-29")).toBe("2027-01-02");
    const late = makeTask({ due_date: "2027-01-02" });
    expect(matchesFilters(late, none, with_({ quick: "due_this_week" }), "2026-12-29")).toBe(true);
  });

  it("assignees and labels: any of several", () => {
    const links = { assigneeIds: [B], labelIds: [L] };
    expect(match(makeTask({}), { assigneeIds: [A, B] }, links)).toBe(true);
    expect(match(makeTask({}), { assigneeIds: [A] }, links)).toBe(false);
    expect(match(makeTask({}), { labelIds: [L] }, links)).toBe(true);
    expect(match(makeTask({}), { labelIds: [L] }, none)).toBe(false);
  });

  it("different filters combine with AND", () => {
    const task = makeTask({ title: "Fix login", priority: "high" });
    const links = { assigneeIds: [A], labelIds: [L] };
    const all = { text: "login", quick: "urgent_high" as const, assigneeIds: [A], labelIds: [L] };
    expect(match(task, all, links)).toBe(true);
    expect(match(task, { ...all, text: "logout" }, links)).toBe(false);
    expect(match(task, { ...all, assigneeIds: [B] }, links)).toBe(false);
    expect(match({ ...task, priority: "low" }, all, links)).toBe(false);
  });
});

describe("URL encoding", () => {
  const search = (query: string) => filtersFromSearch(new URLSearchParams(query));

  it("round-trips every kind of valid filter", () => {
    const cases: BoardFilters[] = [
      NO_FILTERS,
      with_({ text: "Ship it & go?" }),
      with_({ text: "  spaced  " }),
      with_({ quick: "urgent_high" }),
      with_({ quick: "due_this_week" }),
      with_({ assigneeIds: [A, B], labelIds: [L] }),
      { text: "ünïcode 😀", quick: "due_this_week", assigneeIds: [B], labelIds: [L] },
    ];
    for (const filters of cases) {
      expect(filtersFromSearch(filtersToSearch(filters, new URLSearchParams()))).toEqual(filters);
    }
  });

  it("omits defaults so a clean board has a clean URL", () => {
    expect(filtersToSearch(NO_FILTERS, new URLSearchParams()).toString()).toBe("");
  });

  it("uses short stable names", () => {
    const params = filtersToSearch(
      { text: "a", quick: "urgent_high", assigneeIds: [A], labelIds: [L] },
      new URLSearchParams(),
    );
    expect([...params.keys()]).toEqual(["q", "f", "a", "l"]);
    expect(params.get("f")).toBe("urgent");
  });

  it("keeps unrelated params and replaces its own", () => {
    const base = new URLSearchParams("task=abc&q=old&f=week");
    const params = filtersToSearch(with_({ text: "new" }), base);
    expect(params.get("task")).toBe("abc");
    expect(params.get("q")).toBe("new");
    expect(params.has("f")).toBe(false);
    expect(base.get("q")).toBe("old");
  });

  it("drops unknown values and keeps the valid parts", () => {
    expect(search("f=everything").quick).toBe("all");
    expect(search(`a=${A},not-a-uuid,${A.toUpperCase()},,${B}`).assigneeIds).toEqual([A, B]);
    expect(search("l=<script>alert(1)</script>").labelIds).toEqual([]);
    expect(search("zzz=1&f=").quick).toBe("all");
  });

  it("takes the first of repeated params", () => {
    const filters = search(`f=week&f=urgent&q=one&q=two&a=${A}&a=${B}`);
    expect(filters.quick).toBe("due_this_week");
    expect(filters.text).toBe("one");
    expect(filters.assigneeIds).toEqual([A]);
  });

  it("caps text and strips control characters", () => {
    expect(search(`q=${"x".repeat(TEXT_MAX + 50)}`).text).toHaveLength(TEXT_MAX);
    expect(search("q=a%00b%1Fc%7F").text).toBe("abc");
  });

  it("caps the number of ids", () => {
    const many = Array.from(
      { length: 80 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    ).join(",");
    expect(search(`a=${many}`).assigneeIds.length).toBeLessThanOrEqual(50);
  });

  it("never throws on garbage", () => {
    for (const raw of ["%E0%A4%A", "a=%", "q=%ZZ", "&&&==", "q", "?q=1"]) {
      expect(() => search(raw)).not.toThrow();
    }
  });
});

describe("tasks from a quick answer", () => {
  const T1 = "00000000-0000-4000-8000-0000000000c1";
  const T2 = "00000000-0000-4000-8000-0000000000c2";
  const search = (query: string) => filtersFromSearch(new URLSearchParams(query));
  const match = (task: ReturnType<typeof makeTask>, filters: Partial<BoardFilters>, links = none) =>
    matchesFilters(task, links, with_(filters), "2026-12-07");

  it("round-trips the list as t, and leaves it out when empty", () => {
    const filters = with_({ taskIds: [T1, T2] });
    const params = filtersToSearch(filters, new URLSearchParams());
    expect(params.get("t")).toBe(`${T1},${T2}`);
    expect(filtersFromSearch(params)).toEqual(filters);
    expect(filtersToSearch(with_({ taskIds: [] }), new URLSearchParams()).has("t")).toBe(false);
    expect(search("").taskIds).toBeUndefined();
  });

  it("decodes t like the other id lists", () => {
    expect(search(`t=${T1.toUpperCase()},not-a-uuid,${T1},,${T2}`).taskIds).toEqual([T1, T2]);
    expect(search("t=<script>").taskIds).toBeUndefined();
    const many = Array.from(
      { length: 80 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    ).join(",");
    expect(search(`t=${many}`).taskIds?.length).toBeLessThanOrEqual(50);
    expect(() => search("t=%")).not.toThrow();
  });

  it("counts as filtering", () => {
    expect(isFiltering(with_({ taskIds: [T1] }))).toBe(true);
    expect(isFiltering(with_({ taskIds: [] }))).toBe(false);
  });

  it("keeps only listed tasks, combined with the other filters", () => {
    const task = makeTask({ id: T1, title: "Fix login", priority: "high" });
    expect(match(task, { taskIds: [T1] }, none)).toBe(true);
    expect(match(task, { taskIds: [T2] }, none)).toBe(false);
    expect(match(task, { taskIds: [T1], text: "logout" }, none)).toBe(false);
    expect(match(task, { taskIds: [] }, none)).toBe(true);
  });
});
