import { SWATCH_CLASS, TAG_SHAPE } from "../../../components/swatches";
import { toLabelColor } from "../../../lib/colors";
import type { Label } from "../types";

/** A solid label tag (design system section 3). The name is always shown. */
export function LabelTag({ label }: { label: Pick<Label, "name" | "color"> }) {
  const color = toLabelColor(label.color);
  return (
    <span data-color={color} title={label.name} className={`${TAG_SHAPE} ${SWATCH_CLASS[color]}`}>
      {label.name}
    </span>
  );
}
