import { toLabelColor } from "../lib/colors";
import { initials } from "../lib/people";
import { AVATAR_SHAPE, SWATCH_CLASS } from "./swatches";

interface AvatarProps {
  member: { name: string; color: string };
}

/** Initials on the member's color, named by the member's name, which is also its tooltip. */
export function Avatar({ member }: AvatarProps) {
  const color = toLabelColor(member.color);
  return (
    <span
      role="img"
      aria-label={member.name}
      title={member.name}
      data-color={color}
      className={`${AVATAR_SHAPE} ${SWATCH_CLASS[color]}`}
    >
      <span aria-hidden="true">{initials(member.name)}</span>
    </span>
  );
}
