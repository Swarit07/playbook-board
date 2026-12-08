import { use, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { TopBarSlotContext } from "./topBarSlot";

/**
 * A page's actions, shown at the right of the top bar while the page is on screen. A page shown
 * without the app's chrome keeps them in place.
 */
export function TopBarActions({ children }: { children: ReactNode }) {
  const slot = use(TopBarSlotContext);
  if (slot === undefined) return children;
  return slot ? createPortal(children, slot) : null;
}
