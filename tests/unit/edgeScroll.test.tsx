import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEdgeScroll } from "../../src/features/board/components/useEdgeScroll";

const ZONE = 48;
const DWELL = 800;
/** The board's width, and one column's step: the distance between two columns' left edges. */
const WIDTH = 375;
const COLUMN = 260;
const MIDDLE = WIDTH / 2;

/**
 * A sideways scroller with two columns, whose scrollBy moves it at once. `scrolled` is how far it
 * has moved since the lift, which dnd kit adds to the pointer's own movement in its delta.
 */
function board(scrollLeft = 0) {
  const scroller = document.createElement("div");
  let left = scrollLeft;
  Object.defineProperty(scroller, "scrollLeft", {
    get: () => left,
    set: (value: number) => {
      left = value;
    },
  });
  scroller.getBoundingClientRect = () => new DOMRect(0, 0, WIDTH, 600);
  for (const offset of [0, COLUMN]) {
    const column = document.createElement("section");
    column.setAttribute("aria-label", "Column");
    Object.defineProperty(column, "offsetLeft", { value: offset });
    scroller.append(column);
  }
  const scrollBy = vi.fn((options: ScrollToOptions) => {
    left += options.left ?? 0;
  });
  scroller.scrollBy = scrollBy as typeof scroller.scrollBy;
  return { scroller, scrollBy, scrolled: () => left - scrollLeft };
}

function setUp(scrollLeft = 0) {
  const view = board(scrollLeft);
  const hook = renderHook(() =>
    useEdgeScroll({ current: view.scroller }, { zone: ZONE, dwell: DWELL }),
  );
  /** Lifts a card at `x` and returns a move to a screen x, given as dnd kit would report it. */
  const lift = (x: number, smooth = true) => {
    hook.result.current.begin(new MouseEvent("pointerdown", { clientX: x }), smooth);
    return (to: number) => {
      hook.result.current.move(to - x + view.scrolled());
    };
  };
  return { ...view, lift };
}

const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the board's sideways scroll while a card is dragged", () => {
  it("brings in one column when the card touches the right edge and comes back", () => {
    const { scrollBy, lift } = setUp();
    const moveTo = lift(100);

    moveTo(WIDTH - 12);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    moveTo(MIDDLE);
    wait(DWELL * 3);

    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(scrollBy).toHaveBeenCalledWith({ left: COLUMN, behavior: "smooth" });
  });

  it("brings back one column when the card touches the left edge and comes back", () => {
    const { scrollBy, lift } = setUp(COLUMN * 2);
    const moveTo = lift(300);

    moveTo(12);
    moveTo(MIDDLE);
    wait(DWELL * 3);

    expect(scrollBy).toHaveBeenCalledTimes(1);
    expect(scrollBy).toHaveBeenCalledWith({ left: -COLUMN, behavior: "smooth" });
  });

  it("steps one more column per dwell while the card is held at the edge", () => {
    const { scrollBy, lift } = setUp();
    const moveTo = lift(100);

    moveTo(WIDTH - 12);
    wait(DWELL - 1);
    // dnd kit reports the scroll as movement; the card has not moved.
    moveTo(WIDTH - 12);
    expect(scrollBy).toHaveBeenCalledTimes(1);
    wait(1);
    moveTo(WIDTH - 12);
    expect(scrollBy).toHaveBeenCalledTimes(2);
    wait(DWELL);
    expect(scrollBy).toHaveBeenCalledTimes(3);
  });

  it("takes the board scrolling by other means as the board moving, not the card", () => {
    const { scroller, scrollBy, lift } = setUp();
    const moveTo = lift(100);
    moveTo(MIDDLE);

    // A wheel, or another finger, scrolls the board under a card held in the middle.
    scroller.scrollLeft += COLUMN * 2;
    moveTo(MIDDLE);
    wait(DWELL * 2);

    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("scrolls without animating when motion is reduced", () => {
    const { scrollBy, lift } = setUp();
    const moveTo = lift(100, false);

    moveTo(WIDTH - 12);

    expect(scrollBy).toHaveBeenCalledWith({ left: COLUMN, behavior: "auto" });
  });
});
