import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { saveFailures } from "../../src/features/board/data/saveFailures";

const TASK = "00000000-0000-4000-8000-000000000001";

describe("saveFailures", () => {
  it("runs a failure's Retry once, however many places press it", () => {
    const failures = saveFailures(new QueryClient());
    const retry = vi.fn();
    const recorded = failures.add(TASK, ["title"], "Could not save the change.", retry);

    recorded.retry();
    recorded.retry();

    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("does not run a Retry whose fields were all edited again", () => {
    const failures = saveFailures(new QueryClient());
    const retry = vi.fn();
    const recorded = failures.add(TASK, ["title", "priority"], "Could not save the change.", retry);

    failures.edited(TASK, ["title"]);
    failures.edited(TASK, ["priority"]);
    recorded.retry();

    expect(retry).not.toHaveBeenCalled();
  });
});
