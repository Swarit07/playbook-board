import { useEffect, useRef, type RefObject } from "react";

type Side = -1 | 1;

/** Where a pointer or touch started, in viewport pixels. Null for keyboard drags. */
function clientXOf(event: Event | null): number | null {
  if (event instanceof MouseEvent) return event.clientX;
  if (typeof TouchEvent !== "undefined" && event instanceof TouchEvent) {
    return (event.touches[0] ?? event.changedTouches[0])?.clientX ?? null;
  }
  return null;
}

/**
 * Sideways scrolling of the board while a card is dragged. dnd kit's own auto-scroll speeds up
 * the longer a card sits at the edge, which on a phone carries the board past the next column.
 * Here a card held at the side advances exactly one column, then one more per dwell, so the
 * next column stops in view. Vertical page scrolling stays with dnd kit.
 */
export function useEdgeScroll(
  scrollerRef: RefObject<HTMLElement | null>,
  { zone, dwell }: { zone: number; dwell: number },
) {
  const startXRef = useRef<number | null>(null);
  const startScrollRef = useRef(0);
  const smoothRef = useRef(true);
  const edgeRef = useRef<{ side: Side; timer: number } | null>(null);

  function stop() {
    if (edgeRef.current) window.clearInterval(edgeRef.current.timer);
    edgeRef.current = null;
  }

  useEffect(() => stop, []);

  /** One column: the distance between two neighboring columns' left edges, gap included. */
  function step(side: Side) {
    const scroller = scrollerRef.current;
    const columns = scroller?.querySelectorAll<HTMLElement>("section[aria-label]");
    const first = columns?.[0];
    const second = columns?.[1];
    if (!scroller || !first || !second) return;
    scroller.scrollBy({
      left: side * (second.offsetLeft - first.offsetLeft),
      behavior: smoothRef.current ? "smooth" : "auto",
    });
  }

  return {
    /** dnd kit may auto-scroll anything except the board's sideways scroller. */
    canAutoScroll: (element: Element) => element !== scrollerRef.current,

    begin(activatorEvent: Event | null, smooth: boolean) {
      stop();
      startXRef.current = clientXOf(activatorEvent);
      startScrollRef.current = scrollerRef.current?.scrollLeft ?? 0;
      smoothRef.current = smooth;
    },

    /** `deltaX` is dnd kit's, which counts the board's scrolling since the lift as movement. */
    move(deltaX: number) {
      const scroller = scrollerRef.current;
      if (startXRef.current === null || !scroller) return;
      // Where the pointer is on screen: without this, a column scrolled in by the edge would read
      // as the card still at the edge, and the board would run on to its last column.
      const x = startXRef.current + deltaX - (scroller.scrollLeft - startScrollRef.current);
      const rect = scroller.getBoundingClientRect();
      const side: Side | 0 = x > rect.right - zone ? 1 : x < rect.left + zone ? -1 : 0;
      if (side === (edgeRef.current?.side ?? 0)) return;
      stop();
      if (side === 0) return;
      step(side);
      edgeRef.current = {
        side,
        timer: window.setInterval(() => {
          step(side);
        }, dwell),
      };
    },

    end() {
      stop();
      startXRef.current = null;
    },
  };
}
