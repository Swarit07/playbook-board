import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeServer } from "./helpers/fakeServer";

const server = createFakeServer();
vi.mock("../../src/lib/supabase", () => ({ supabase: { ok: true, client: server.client } }));

/** Counts every request sent through the shared deadline, then sends it as the real one does. */
const deadlines = vi.hoisted(() => ({ count: 0 }));
vi.mock("../../src/lib/withDeadline", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/lib/withDeadline")>();
  return {
    ...real,
    withDeadline: <T>(send: (signal: AbortSignal) => PromiseLike<T>) => {
      deadlines.count += 1;
      return real.withDeadline(send);
    },
  };
});

const api = await import("../../src/features/board/data/api");

const TASK = "00000000-0000-4000-8000-0000000000d1";

afterEach(() => {
  server.reset();
  deadlines.count = 0;
});

describe("the board's writes", () => {
  it("wait on the one shared deadline", async () => {
    server.db.tasks.push({ id: TASK, title: "Before" });

    await api.updateTask(TASK, { title: "After" });
    await api.deleteTask(TASK);

    expect(deadlines.count).toBe(2);
  });
});
