import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, it } from "vitest";
import { useOpenTask, type TaskInUrl } from "../../src/features/board/useOpenTask";

const ID = "00000000-0000-4000-8000-000000000001";

/** The hook on a page with one earlier entry in history, so going back twice would leave it. */
function setup(initial = "/") {
  const result: { current: TaskInUrl | null } = { current: null };
  function Page() {
    result.current = useOpenTask();
    return null;
  }
  const router = createMemoryRouter([{ path: "/", Component: Page }], {
    initialEntries: ["/?earlier", initial],
    initialIndex: 1,
  });
  renderHook(() => null, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <>
        <RouterProvider router={router} />
        {children}
      </>
    ),
  });
  const hook = () => {
    if (!result.current) throw new Error("not rendered");
    return result.current;
  };
  return { router, hook };
}

describe("useOpenTask", () => {
  it("goes back only once when asked to close twice before history moves", async () => {
    const { router, hook } = setup();
    act(() => {
      hook().open(ID);
    });
    expect(router.state.location.search).toBe(`?task=${ID}`);

    await act(async () => {
      const { close } = hook();
      close();
      close();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(router.state.location.search).toBe("");
  });

  it("can close the same task again after it is reopened", async () => {
    const { router, hook } = setup();
    for (let round = 0; round < 2; round += 1) {
      act(() => {
        hook().open(ID);
      });
      await act(async () => {
        hook().close();
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(router.state.location.search).toBe("");
    }
  });

  it.each([
    "not-a-uuid",
    "00000000-0000-4000-8000-00000000000",
    `${ID}x`,
    "<img src=x onerror=alert(1)>",
    "",
  ])("gives no task for %j and calls it malformed", (value) => {
    const { hook } = setup(`/?task=${encodeURIComponent(value)}`);
    expect(hook().id).toBeNull();
    expect(hook().malformed).toBe(true);
    expect(Object.values(hook())).not.toContain(value);
  });

  it("gives the id for a valid UUID and no task without the parameter", () => {
    expect(setup(`/?task=${ID}`).hook()).toMatchObject({ id: ID, malformed: false });
    expect(setup().hook()).toMatchObject({ id: null, malformed: false });
  });
});
