import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEMO_IDS_CAP,
  forgetMissingDemoTasks,
  readDemoTaskIds,
  rememberDemoTasks,
} from "../../src/features/board/demoTasks";

const GUEST = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
const key = (guest: string) => `playbook:demo-tasks:${guest}`;

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("demo task ids", () => {
  it("remembers the sample ids for the guest who loaded them, and only them", () => {
    rememberDemoTasks(GUEST, ids(3));

    expect(readDemoTaskIds(GUEST)).toEqual(ids(3));
    expect(readDemoTaskIds(OTHER)).toEqual([]);
  });

  it("keeps the newest ids past the cap", () => {
    rememberDemoTasks(GUEST, ids(DEMO_IDS_CAP));
    rememberDemoTasks(GUEST, ["00000000-0000-4000-8000-ffffffffffff"]);
    const kept = readDemoTaskIds(GUEST);
    expect(kept).toHaveLength(DEMO_IDS_CAP);
    expect(kept.at(-1)).toBe("00000000-0000-4000-8000-ffffffffffff");
  });

  it("adds to what is remembered without repeating an id", () => {
    rememberDemoTasks(GUEST, ids(2));
    rememberDemoTasks(GUEST, ids(3));
    expect(readDemoTaskIds(GUEST)).toEqual(ids(3));
  });

  it.each([
    ["not JSON", "{oops"],
    ["not an array", '{"ids":[]}'],
    ["a value that is not a UUID", JSON.stringify(["not-a-uuid"])],
    ["too many ids", JSON.stringify(ids(DEMO_IDS_CAP + 1))],
  ])("ignores and removes %s", (_case, stored) => {
    localStorage.setItem(key(GUEST), stored);

    expect(readDemoTaskIds(GUEST)).toEqual([]);
    expect(localStorage.getItem(key(GUEST))).toBeNull();
  });

  it("forgets ids that are no longer on the board, and the key once none are left", () => {
    rememberDemoTasks(GUEST, ids(3));

    forgetMissingDemoTasks(GUEST, new Set(ids(3).slice(1)));
    expect(readDemoTaskIds(GUEST)).toEqual(ids(3).slice(1));

    forgetMissingDemoTasks(GUEST, new Set());
    expect(localStorage.getItem(key(GUEST))).toBeNull();
  });

  it("returns the same list while nothing changed, so it can drive rendering", () => {
    rememberDemoTasks(GUEST, ids(2));
    expect(readDemoTaskIds(GUEST)).toBe(readDemoTaskIds(GUEST));
  });

  it("does nothing and throws nothing when storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("denied");
    });

    expect(() => {
      rememberDemoTasks(GUEST, ids(2));
      forgetMissingDemoTasks(GUEST, new Set());
    }).not.toThrow();
    expect(readDemoTaskIds(GUEST)).toEqual([]);
  });
});
