import { useEffect } from "react";
import "./edgeLight.css";

/** What the light can sit on: a pane, or a card that opts in. */
const TARGET = ".surface-pane, [data-edge-light]";
const LIT = "data-edge-lit";

/**
 * The cursor edge light: one passive pointer listener for the whole page, at most one update a
 * frame, on the one pane or card under the pointer. Off on touch screens and under reduced
 * motion, while the tab is hidden, and while a button is held (a drag, or a press).
 */
export function useEdgeLight(): void {
  useEffect(() => {
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let lit: HTMLElement | null = null;
    let last: PointerEvent | null = null;
    let frame = 0;

    const clear = () => {
      lit?.removeAttribute(LIT);
      lit = null;
    };

    const paint = () => {
      frame = 0;
      const event = last;
      if (!event) return;
      const target = event.target instanceof Element ? event.target.closest(TARGET) : null;
      const next = target instanceof HTMLElement ? target : null;
      if (next !== lit) {
        clear();
        lit = next;
        lit?.setAttribute(LIT, "");
      }
      if (!lit) return;
      const box = lit.getBoundingClientRect();
      lit.style.setProperty("--edge-x", `${String(event.clientX - box.left)}px`);
      lit.style.setProperty("--edge-y", `${String(event.clientY - box.top)}px`);
    };

    const onMove = (event: PointerEvent) => {
      if (
        document.hidden ||
        event.pointerType !== "mouse" ||
        event.buttons !== 0 ||
        !finePointer.matches ||
        reduced.matches
      ) {
        last = null;
        clear();
        return;
      }
      last = event;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onLeave = () => {
      last = null;
      clear();
    };
    const onVisibility = () => {
      if (document.hidden) onLeave();
    };

    document.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    document.addEventListener("pointerdown", onLeave, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("pointerdown", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      if (frame) cancelAnimationFrame(frame);
      clear();
    };
  }, []);
}
