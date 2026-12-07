import { describe, expect, it, vi } from "vitest";
import {
  clearOrder,
  DEFAULT_ORDER,
  readOrder,
  writeOrder,
  type WidgetId,
} from "../../src/features/insights/widgetOrder";

const KEY = "insights-order:test";

/** An in-memory Storage, as the browser's behaves. */
function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => {
      data.clear();
    },
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

/** A Storage whose every call throws, as Safari's private mode or a blocked origin can. */
function throwingStorage(): Storage {
  const fail = () => {
    throw new DOMException("blocked", "SecurityError");
  };
  return {
    length: 0,
    clear: fail,
    getItem: fail,
    key: fail,
    removeItem: fail,
    setItem: fail,
  };
}

const stored = (value: unknown) => memoryStorage({ [KEY]: JSON.stringify(value) });

describe("readOrder", () => {
  it("is the default with nothing stored or no storage", () => {
    expect(readOrder(memoryStorage(), KEY)).toEqual(DEFAULT_ORDER);
    expect(readOrder(null, KEY)).toEqual(DEFAULT_ORDER);
  });

  it("returns a valid stored order as it is", () => {
    const order: WidgetId[] = [
      "session",
      "flow",
      "completion",
      "by_label",
      "due_next",
      "priority_mix",
    ];
    expect(readOrder(stored(order), KEY)).toEqual(order);
  });

  it("returns a fresh array, never the shared default", () => {
    const order = readOrder(null, KEY);
    order.reverse();
    expect(DEFAULT_ORDER[0]).toBe("flow");
  });

  it("reads garbage as the default", () => {
    for (const raw of ["not json", "{}", '"flow"', "42", "null", "[1,2,3]", ""]) {
      expect(readOrder(memoryStorage({ [KEY]: raw }), KEY)).toEqual(DEFAULT_ORDER);
    }
  });

  it("appends missing widgets in default order", () => {
    expect(readOrder(stored(["due_next", "flow"]), KEY)).toEqual([
      "due_next",
      "flow",
      "completion",
      "by_label",
      "priority_mix",
      "session",
    ]);
  });

  it("drops unknown ids and non-strings, and keeps a duplicate's first place", () => {
    expect(
      readOrder(stored(["session", "nope", 7, null, "session", "flow", { id: "flow" }]), KEY),
    ).toEqual(["session", "flow", "completion", "by_label", "due_next", "priority_mix"]);
  });

  it("ignores ids inherited from Object.prototype", () => {
    expect(readOrder(stored(["constructor", "toString"]), KEY)).toEqual(DEFAULT_ORDER);
  });

  it("reads an oversized value as the default without parsing it", () => {
    const parse = vi.spyOn(JSON, "parse");
    const huge = JSON.stringify(Array.from({ length: 500 }, () => "session"));
    expect(readOrder(memoryStorage({ [KEY]: huge }), KEY)).toEqual(DEFAULT_ORDER);
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
  });

  it("never throws when storage does", () => {
    expect(readOrder(throwingStorage(), KEY)).toEqual(DEFAULT_ORDER);
  });
});

describe("writeOrder and clearOrder", () => {
  it("round-trips through readOrder", () => {
    const storage = memoryStorage();
    const order: WidgetId[] = [
      "priority_mix",
      "session",
      "flow",
      "completion",
      "by_label",
      "due_next",
    ];
    writeOrder(storage, KEY, order);
    expect(readOrder(storage, KEY)).toEqual(order);
  });

  it("stores only the ids, as JSON", () => {
    const storage = memoryStorage();
    writeOrder(storage, KEY, DEFAULT_ORDER);
    expect(JSON.parse(storage.getItem(KEY) ?? "")).toEqual([...DEFAULT_ORDER]);
  });

  it("clears the stored value", () => {
    const storage = stored(["session"]);
    clearOrder(storage, KEY);
    expect(storage.getItem(KEY)).toBeNull();
  });

  it("does nothing, silently, without storage or when storage throws", () => {
    expect(() => {
      writeOrder(null, KEY, DEFAULT_ORDER);
      clearOrder(null, KEY);
      writeOrder(throwingStorage(), KEY, DEFAULT_ORDER);
      clearOrder(throwingStorage(), KEY);
    }).not.toThrow();
  });

  it("survives a full storage", () => {
    const storage = memoryStorage();
    storage.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    expect(() => {
      writeOrder(storage, KEY, DEFAULT_ORDER);
    }).not.toThrow();
  });
});
