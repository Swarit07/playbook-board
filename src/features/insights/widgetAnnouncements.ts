/** Where a widget sits, for the live region while it is moved. */
export interface WidgetSpot {
  title: string;
  /** 1-based. */
  position: number;
  total: number;
}

const where = ({ position, total }: WidgetSpot) =>
  `position ${String(position)} of ${String(total)}`;

/** Read once, through each handle's description, never as part of its name. */
export const WIDGET_DRAG_INSTRUCTIONS =
  "To move a widget with the keyboard, press Space to pick it up. Use the arrow keys to move it, Space to drop it, and Escape to cancel.";

export const announceWidgetLift = (spot: WidgetSpot) =>
  `Picked up ${spot.title} widget. Position ${String(spot.position)} of ${String(spot.total)}.`;

export const announceWidgetMove = (spot: WidgetSpot) => `${spot.title} widget: ${where(spot)}.`;

export const announceWidgetDrop = (spot: WidgetSpot, moved: boolean) =>
  moved
    ? `Moved ${spot.title} widget to ${where(spot)}.`
    : `Dropped ${spot.title} widget back in ${where(spot)}.`;

export const announceWidgetCancel = (spot: WidgetSpot) =>
  `Cancelled. ${spot.title} widget is back in ${where(spot)}.`;

export const LAYOUT_RESET = "Layout reset to the default order.";
