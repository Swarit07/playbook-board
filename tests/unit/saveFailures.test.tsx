import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dismissAllToasts, useToasts } from "../../src/components/toast/toastStore";
import {
  reportSaveFailure,
  saveFailures,
  useSaveError,
} from "../../src/features/board/data/saveFailures";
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

  describe("a failure the open drawer says", () => {
    const FAILED = "Could not save the change. Retry in a moment.";
    const spot = (field: string) => ({ taskId: TASK, fields: [field] });

    afterEach(() => {
      act(() => {
        dismissAllToasts();
      });
    });

    /** The toasts, with a drawer showing `shown`'s failures (none when null). */
    function view(client: QueryClient, shown: string | null) {
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      );
      return renderHook(
        () => {
          useSaveError(shown);
          return useToasts();
        },
        { wrapper },
      );
    }

    const report = (client: QueryClient, field: string, retry: (() => void) | null = vi.fn()) => {
      act(() => {
        reportSaveFailure(client, { message: FAILED, retry, spot: spot(field) });
      });
    };

    it("is shown in its toast and announced only by the drawer", () => {
      const client = new QueryClient();
      const toasts = view(client, TASK);
      report(client, "priority");
      expect(toasts.result.current.map((toast) => toast.quiet)).toEqual([true]);
    });

    it("is announced by its toast when no drawer shows that task", () => {
      const client = new QueryClient();
      const toasts = view(client, "00000000-0000-4000-8000-000000000002");
      report(client, "priority");
      expect(toasts.result.current.map((toast) => toast.quiet)).toEqual([undefined]);
    });

    it("is announced by its toast once the drawer has closed", () => {
      const client = new QueryClient();
      view(client, TASK).unmount();
      const toasts = view(client, null);
      report(client, "priority");
      expect(toasts.result.current.map((toast) => toast.quiet)).toEqual([undefined]);
    });

    it("is announced by its toast when the drawer already says the same words", () => {
      const client = new QueryClient();
      const toasts = view(client, TASK);
      report(client, "priority");
      report(client, "due_date");
      expect(toasts.result.current.map((toast) => toast.quiet)).toEqual([true, undefined]);
    });

    it("is shown quietly when the open drawer says it in its own words", () => {
      const client = new QueryClient();
      const toasts = view(client, TASK);
      act(() => {
        reportSaveFailure(client, { message: FAILED, retry: vi.fn(), saidIn: TASK });
      });
      expect(toasts.result.current.map((toast) => toast.quiet)).toEqual([true]);
    });

    it("is announced by its toast when the task that would say it is not open", () => {
      const client = new QueryClient();
      const toasts = view(client, null);
      act(() => {
        reportSaveFailure(client, { message: FAILED, retry: vi.fn(), saidIn: TASK });
      });
      expect(toasts.result.current.map((toast) => toast.quiet)).toEqual([undefined]);
    });

    it("is announced by its toast when the drawer keeps showing a failure with Retry", () => {
      const client = new QueryClient();
      const toasts = view(client, TASK);
      report(client, "priority");
      act(() => {
        reportSaveFailure(client, {
          message: "This was changed elsewhere, so your change was not saved.",
          retry: null,
          spot: spot("title"),
        });
      });
      expect(toasts.result.current.map((toast) => toast.quiet)).toEqual([true, undefined]);
    });
  });
});
