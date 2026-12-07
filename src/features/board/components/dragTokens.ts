export interface DropMotion {
  /** Milliseconds; 0 under reduced motion, where tokens.css zeroes it. */
  duration: number;
  easing: string;
}

export interface DragTokens {
  motion: DropMotion;
  /** Pixels a mouse must travel before a press becomes a drag, so clicks stay clicks. */
  distance: number;
  /** A touch must be held this long (ms) before it lifts a card, so swipes still scroll. */
  pressDelay: number;
  /** Pixels a held touch may wander before it counts as a scroll instead. */
  pressTolerance: number;
}

function readLength(style: CSSStyleDeclaration, name: string): number {
  const value = Number.parseFloat(style.getPropertyValue(name));
  return Number.isFinite(value) ? value : 0;
}

function readDuration(style: CSSStyleDeclaration, name: string): number {
  const raw = style.getPropertyValue(name).trim();
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return 0;
  return raw.endsWith("ms") ? value : value * 1000;
}

/** Drag timing and thresholds, read from tokens.css. */
export function readDragTokens(): DragTokens {
  const style = getComputedStyle(document.documentElement);
  return {
    motion: {
      duration: readDuration(style, "--duration-drop"),
      easing: style.getPropertyValue("--ease-out").trim() || "ease-out",
    },
    distance: readLength(style, "--drag-distance"),
    pressDelay: readDuration(style, "--drag-press-delay"),
    pressTolerance: readLength(style, "--drag-press-tolerance"),
  };
}
