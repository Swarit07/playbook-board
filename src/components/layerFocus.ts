/**
 * Whether focus is already inside an open dialog other than `own`: a layer that opened while
 * `own` was closing, such as a confirmation or the command menu. A closing layer then leaves
 * focus where it is instead of taking it back to what opened it.
 */
export function focusIsInAnotherDialog(own: Element | null): boolean {
  const dialog = document.activeElement?.closest('[role="dialog"], [role="alertdialog"]');
  return dialog != null && dialog !== own && !own?.contains(dialog);
}
