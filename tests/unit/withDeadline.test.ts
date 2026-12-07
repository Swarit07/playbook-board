import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WRITE_TIMEOUT_MS, withDeadline } from "../../src/lib/withDeadline";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("withDeadline", () => {
  it("is 15 seconds, as the task writes use", () => {
    expect(WRITE_TIMEOUT_MS).toBe(15_000);
  });

  it("returns the answer and clears its timer", async () => {
    const result = await withDeadline(() => Promise.resolve("ok"));
    expect(result).toBe("ok");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears its timer when the request throws", async () => {
    await expect(withDeadline(() => Promise.reject(new Error("x")))).rejects.toThrow("x");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts the signal at the deadline and not before", async () => {
    let seen: AbortSignal | null = null;
    const pending = withDeadline(
      (signal) =>
        new Promise<string>((resolve) => {
          seen = signal;
          signal.addEventListener("abort", () => {
            resolve("aborted");
          });
        }),
    );
    await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS - 1);
    expect((seen as AbortSignal | null)?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toBe("aborted");
    expect(vi.getTimerCount()).toBe(0);
  });
});
