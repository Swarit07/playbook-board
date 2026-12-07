import {
  QueryClientProvider,
  onlineManager,
  useMutation,
  type QueryClient,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { taskMutationKey, taskWriteScope } from "../../src/features/board/data/mutationSupport";
import { useUnsavedWritesWarning } from "../../src/features/board/useUnsavedWritesWarning";
import { failedDrafts } from "../../src/features/task/data/failedDrafts";
import { createQueryClient } from "../../src/lib/queryClient";

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Whether leaving the page now would ask first. */
function wouldAsk(): boolean {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function deferred() {
  let settle!: (ok: boolean) => void;
  const promise = new Promise<void>((resolve, reject) => {
    settle = (ok) => {
      if (ok) resolve();
      else reject(new Error("refused"));
    };
  });
  return { promise, settle };
}

/** The warning, plus a task write and an unrelated write that answer when told to. */
function useHarness(answers: Map<number, ReturnType<typeof deferred>>) {
  useUnsavedWritesWarning();
  const task = useMutation({
    mutationKey: taskMutationKey,
    scope: taskWriteScope,
    retry: false,
    mutationFn: (n: number) => answers.get(n)?.promise ?? Promise.resolve(),
  });
  const other = useMutation({
    mutationKey: ["settings"],
    mutationFn: (n: number) => answers.get(n)?.promise ?? Promise.resolve(),
  });
  return { task: task.mutate, other: other.mutate };
}

beforeEach(() => {
  client = createQueryClient();
});

afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
});

describe("useUnsavedWritesWarning", () => {
  it("does not ask when nothing is being saved", () => {
    renderHook(() => useHarness(new Map()), { wrapper });
    expect(wouldAsk()).toBe(false);
  });

  it("asks while a task write is pending and stops once it settles", async () => {
    const first = deferred();
    const { result } = renderHook(() => useHarness(new Map([[1, first]])), { wrapper });

    act(() => {
      result.current.task(1);
    });
    await waitFor(() => {
      expect(wouldAsk()).toBe(true);
    });

    await act(async () => {
      first.settle(true);
      await first.promise;
    });
    await waitFor(() => {
      expect(wouldAsk()).toBe(false);
    });
  });

  it("keeps asking while a later write waits its turn, and stops after a failure too", async () => {
    const first = deferred();
    const second = deferred();
    const { result } = renderHook(
      () =>
        useHarness(
          new Map([
            [1, first],
            [2, second],
          ]),
        ),
      { wrapper },
    );

    act(() => {
      result.current.task(1);
      result.current.task(2);
    });
    await act(async () => {
      first.settle(true);
      await first.promise;
    });
    expect(wouldAsk()).toBe(true);

    await act(async () => {
      second.settle(false);
      await second.promise.catch(() => undefined);
    });
    await waitFor(() => {
      expect(wouldAsk()).toBe(false);
    });
  });

  it("asks while a task write is paused offline", async () => {
    const { result } = renderHook(() => useHarness(new Map()), { wrapper });
    onlineManager.setOnline(false);

    act(() => {
      result.current.task(1);
    });
    await waitFor(() => {
      expect(client.getMutationCache().getAll()[0]?.state.isPaused).toBe(true);
    });
    expect(wouldAsk()).toBe(true);

    act(() => {
      onlineManager.setOnline(true);
    });
    await waitFor(() => {
      expect(wouldAsk()).toBe(false);
    });
  });

  it("also sets returnValue, which older browsers need to ask", async () => {
    const held = deferred();
    const { result } = renderHook(() => useHarness(new Map([[1, held]])), { wrapper });
    act(() => {
      result.current.task(1);
    });
    await waitFor(() => {
      expect(wouldAsk()).toBe(true);
    });

    // A plain Event ignores returnValue = true; give it the string field BeforeUnloadEvent has.
    const event = new Event("beforeunload", { cancelable: true });
    Object.defineProperty(event, "returnValue", { value: "", writable: true });
    window.dispatchEvent(event);

    expect(Reflect.get(event, "returnValue")).toBe(true);
  });

  it("ignores writes that are not task writes", async () => {
    const held = deferred();
    const { result } = renderHook(() => useHarness(new Map([[1, held]])), { wrapper });

    act(() => {
      result.current.other(1);
    });
    await waitFor(() => {
      expect(client.isMutating()).toBe(1);
    });
    expect(wouldAsk()).toBe(false);
  });

  it("stops asking once the page is gone", async () => {
    const held = deferred();
    const { result, unmount } = renderHook(() => useHarness(new Map([[1, held]])), { wrapper });
    act(() => {
      result.current.task(1);
    });
    await waitFor(() => {
      expect(wouldAsk()).toBe(true);
    });

    unmount();
    expect(wouldAsk()).toBe(false);
  });

  it("asks while a comment that failed to send is kept only as a draft", () => {
    renderHook(() => useHarness(new Map()), { wrapper });
    expect(wouldAsk()).toBe(false);
    const drafts = failedDrafts(client);
    const draft = (commentId: string) => ({
      commentId,
      taskId: "t1",
      body: "Looks good",
      toastId: null,
      retry: () => undefined,
    });
    act(() => {
      drafts.add(draft("c1"));
      drafts.add(draft("c2"));
    });
    expect(wouldAsk()).toBe(true);
    act(() => {
      drafts.remove((entry) => entry.commentId === "c1");
    });
    expect(wouldAsk()).toBe(true);
    act(() => {
      drafts.remove((entry) => entry.commentId === "c2");
    });
    expect(wouldAsk()).toBe(false);
  });
});
