/** The six colors stored in `labels.color` and `team_members.color`, in picker order. */
export const LABEL_COLORS = ["violet", "gray", "orange", "green", "amber", "blue"] as const;

export type LabelColor = (typeof LABEL_COLORS)[number];

/** Each color's name, so a choice is never made by color alone. */
export const COLOR_NAMES: Record<LabelColor, string> = {
  violet: "Violet",
  gray: "Gray",
  orange: "Orange",
  green: "Green",
  amber: "Amber",
  blue: "Blue",
};

const known = new Set<string>(LABEL_COLORS);

/** A stored color as one of the six; anything else reads as gray. */
export function toLabelColor(value: string): LabelColor {
  return known.has(value) ? (value as LabelColor) : "gray";
}
