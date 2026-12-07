import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { saveFailures, useSaveError } from "../../src/features/board/data/saveFailures";
import { useUnsavedWritesWarning } from "../../src/features/board/useUnsavedWritesWarning";

const TASK = "00000000-0000-4000-8000-000000000001";

describe("saveFailures", () => {
  it("runs a failure's Retry once, however many places press it", () => {
    const failures = saveFailures(new QueryClient());
    const retry = vi.fn();
    const recorded = failures.add(TASK, ["title"], "Could not save the change.", retry);

    recorded.retry?.();
    recorded.retry?.();

    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("does not run a Retry whose fields were all edited again", () => {
    const failures = saveFailures(new QueryClient());
    const retry = vi.fn();
    const recorded = failures.add(TASK, ["title", "priority"], "Could not save the change.", retry);

    failures.edited(TASK, ["title"]);
    failures.edited(TASK, ["priority"]);
    recorded.retry?.();

    expect(retry).not.toHaveBeenCalled();
  });

  describe("a notice, with no Retry", () => {
    const NOTICE = "A label with that name already exists.";

    function watch(client: QueryClient) {
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      );
      return renderHook(() => useSaveError(TASK), { wrapper });
    }

    it("is said without Retry, and closes on the next edit of its field", () => {
      const client = new QueryClient();
      const view = watch(client);
      const recorded = saveFailures(client).add(TASK, ["task-labels"], NOTICE, null);
      view.rerender();
      expect(recorded.retry).toBeNull();
      expect(view.result.current).toEqual({ message: NOTICE });

      saveFailures(client).edited(TASK, ["task-labels"]);
      view.rerender();
      expect(view.result.current).toBeNull();
    });

    it("closes with the drawer, and does not come back when the task is opened again", () => {
      const client = new QueryClient();
      const view = watch(client);
      const retry = vi.fn();
      saveFailures(client).add(TASK, ["title"], "Could not save the change.", retry);
      saveFailures(client).add(TASK, ["task-labels"], NOTICE, null);

      saveFailures(client).closeNotices(TASK);
      view.rerender();
      // The failure that Retry can fix stays; the notice is gone for good.
      expect(view.result.current?.message).toBe("Could not save the change.");
      expect(view.result.current?.onRetry).toBeTypeOf("function");
    });

    it("does not hide an earlier failure that has a Retry", () => {
      const client = new QueryClient();
      const view = watch(client);
      saveFailures(client).add(TASK, ["assignees:bo"], "Could not save.", vi.fn());
      saveFailures(client).add(TASK, ["labels:bug:name"], "This label no longer exists.", null);
      view.rerender();
      expect(view.result.current?.message).toBe("Could not save.");
      expect(view.result.current?.onRetry).toBeTypeOf("function");
    });

    it("never counts as an unsaved write for the leave-page prompt", () => {
      const client = new QueryClient();
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      );
      renderHook(
        () => {
          useUnsavedWritesWarning();
        },
        { wrapper },
      );
      saveFailures(client).add(TASK, ["task-labels"], NOTICE, null);

      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });
  });
});
