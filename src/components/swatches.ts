import type { LabelColor } from "../lib/colors";

/** Fill and ink for each stored color (design system section 3), as whole class names. */
export const SWATCH_CLASS: Record<LabelColor, string> = {
  violet: "bg-(--label-violet) text-(--label-violet-ink)",
  gray: "bg-(--label-gray) text-(--label-gray-ink)",
  orange: "bg-(--label-orange) text-(--label-orange-ink)",
  green: "bg-(--label-green) text-(--label-green-ink)",
  amber: "bg-(--label-amber) text-(--label-amber-ink)",
  blue: "bg-(--label-blue) text-(--label-blue-ink)",
};

/** The label tag's shape: 18 px tall, 5 px radius, 10 px mono, uppercase, weight 600. */
export const TAG_SHAPE =
  "inline-flex h-(--label-height) max-w-full flex-none items-center truncate rounded-(--label-radius) px-1.5 font-mono text-(length:--text-label) leading-none font-(--weight-semibold) tracking-(--tracking-label) whitespace-nowrap uppercase";

/** The avatar's shape: a 20 px circle with centered initials. */
export const AVATAR_SHAPE =
  "grid size-(--avatar-size) flex-none place-items-center rounded-full text-(length:--text-avatar) leading-none font-(--weight-semibold)";
