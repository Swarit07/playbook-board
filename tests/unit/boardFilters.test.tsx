import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from "react-router";
import { describe, expect, it } from "vitest";
import { useBoardFilters } from "../../src/features/board/useBoardFilters";
import { NO_FILTERS } from "../../src/lib/filters";

const TASK = "00000000-0000-4000-8000-000000000001";
const LABEL = "00000000-0000-4000-8000-0000000000aa";

function setup(initial: string, state: unknown = null) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[{ pathname: "/", search: initial.slice(1), state }]}>
      {children}
    </MemoryRouter>
  );
  return renderHook(
    () => ({
      hook: useBoardFilters(),
      location: useLocation(),
      type: useNavigationType(),
      navigate: useNavigate(),
    }),
    { wrapper },
  );
}

describe("useBoardFilters", () => {
  it("reads the filters from the URL", () => {
    const { result } = setup(`/?q=beta&f=urgent&l=${LABEL}`);
    expect(result.current.hook.filters).toEqual({
      text: "beta",
      quick: "urgent_high",
      assigneeIds: [],
      labelIds: [LABEL],
    });
  });

  it("writes a quick filter as a new history entry and keeps the open task", () => {
    const { result } = setup(`/?task=${TASK}`);
    act(() => {
      result.current.hook.update({ ...NO_FILTERS, quick: "due_this_week" });
    });
    expect(result.current.type).toBe("PUSH");
    const params = new URLSearchParams(result.current.location.search);
    expect(params.get("f")).toBe("week");
    expect(params.get("task")).toBe(TASK);
    expect(result.current.hook.filters.quick).toBe("due_this_week");
  });

  it("replaces the entry while the title text is typed", () => {
    const { result } = setup("/?f=urgent");
    act(() => {
      result.current.hook.update({ ...result.current.hook.filters, text: "b" });
    });
    act(() => {
      result.current.hook.update({ ...result.current.hook.filters, text: "be" });
    });
    expect(result.current.type).toBe("REPLACE");
    expect(new URLSearchParams(result.current.location.search).get("q")).toBe("be");
  });

  it("clears every filter in one new entry, keeping the open task", () => {
    const { result } = setup(`/?q=beta&f=urgent&task=${TASK}`);
    act(() => {
      result.current.hook.clear();
    });
    expect(result.current.type).toBe("PUSH");
    expect(result.current.location.search).toBe(`?task=${TASK}`);
    expect(result.current.hook.filters).toEqual(NO_FILTERS);
  });

  it("does nothing when nothing changes", () => {
    const { result } = setup("/?f=urgent");
    const before = result.current.location.key;
    act(() => {
      result.current.hook.update({ ...result.current.hook.filters });
    });
    expect(result.current.location.key).toBe(before);
  });

  it("follows Back to a filter it wrote earlier", () => {
    const { result } = setup("/");
    act(() => {
      result.current.hook.update({ ...NO_FILTERS, quick: "urgent_high" });
    });
    act(() => {
      result.current.hook.update({ ...NO_FILTERS, quick: "all" });
    });
    expect(result.current.hook.filters.quick).toBe("all");

    act(() => {
      void result.current.navigate(-1);
    });

    expect(result.current.hook.filters.quick).toBe("urgent_high");
  });

  it("keeps every typed letter", () => {
    const { result } = setup("/");
    act(() => {
      result.current.hook.update({ ...NO_FILTERS, text: "A" });
      result.current.hook.update({ ...NO_FILTERS, text: "Al" });
      result.current.hook.update({ ...NO_FILTERS, text: "Alp" });
    });
    expect(result.current.hook.filters.text).toBe("Alp");
    expect(new URLSearchParams(result.current.location.search).get("q")).toBe("Alp");
  });

  it("keeps the entry's state when typing replaces it, so an open task stays marked", () => {
    const { result } = setup(`/?task=${TASK}`, { openedTask: TASK });
    act(() => {
      result.current.hook.update({ ...NO_FILTERS, text: "b" });
    });
    expect(result.current.type).toBe("REPLACE");
    expect(result.current.location.state).toEqual({ openedTask: TASK });
  });
});
