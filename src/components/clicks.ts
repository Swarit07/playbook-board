/**
 * The second or later click of a double click: a hurried repeat. Buttons that create ignore it,
 * so a double click makes one task. Keyboard presses have a detail of 0 and always count.
 */
export const isRepeatClick = (event: { detail: number }) => event.detail > 1;

/**
 * For something that opens: whether a click is the later click of a double click whose earlier
 * click went elsewhere, such as onto a button that went away and left this under the pointer.
 * Takes the detail of the last click this element had, and records this one.
 */
export function landedFromElsewhere(event: { detail: number }, last: { current: number }) {
  const elsewhere = event.detail > 1 && last.current !== event.detail - 1;
  last.current = event.detail;
  return elsewhere;
}
