/** Where a card is, for the board's live region. */
export interface Spot {
  title: string;
  column: string;
  /** 1-based. */
  position: number;
  total: number;
}

const where = ({ column, position, total }: Spot) =>
  `${column}, position ${String(position)} of ${String(total)}`;

/** Read once, through each card's description, never as part of its name. */
export const DRAG_INSTRUCTIONS =
  "To move a card with the keyboard, press Space to pick it up. Use the arrow keys to move it up and down a column or across columns, Space to drop it, and Escape to cancel.";

export const announceLift = (spot: Spot) => `Picked up ${spot.title}. ${where(spot)}.`;

export const announceMove = (spot: Spot) => `${spot.title}: ${where(spot)}.`;

/** The same sentence the arrow buttons use, so both paths sound alike. */
export const announceDrop = (spot: Spot, moved: boolean) =>
  moved ? `Moved ${spot.title} to ${where(spot)}` : `Dropped ${spot.title} back in ${where(spot)}`;

export const announceCancel = (spot: Spot) => `Cancelled. ${spot.title} is back in ${where(spot)}.`;
