/** A single-line text field in the well style, with the error state from `aria-invalid`. */
export const TEXT_FIELD =
  "h-(--control-height) w-full min-w-0 rounded-control border border-transparent bg-well px-2.5 font-[inherit] text-control text-fg-1 shadow-(--field-ring) outline-offset-(--focus-ring-offset) placeholder:text-fg-3 hover:bg-(--control-fill) focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-(--focus-ring-color) focus-visible:outline-solid aria-invalid:border-danger";

/** A visible field label. */
export const FIELD_LABEL = "text-meta font-(--weight-semibold) text-fg-2";

/** An error message under its field. */
export const FIELD_ERROR = "m-0 text-meta text-danger";

const button =
  "control h-(--control-height-sm) flex-none cursor-pointer rounded-control border-0 px-2.5 text-control font-(--weight-semibold) disabled:cursor-default disabled:opacity-(--disabled-opacity)";

/** The accent button for the one main action of a form. */
export const BUTTON_PRIMARY = `${button} bg-accent text-accent-ink hover:bg-accent hover:text-accent-ink`;

/** A quieter button beside it. */
export const BUTTON_SECONDARY = `${button} bg-(--control-fill) text-fg-1`;
