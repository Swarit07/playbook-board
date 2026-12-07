import { splitOverflow } from "../lib/people";
import { Avatar } from "./Avatar";
import { AVATAR_SHAPE } from "./swatches";

interface AvatarStackProps {
  members: readonly { id: string; name: string; color: string }[];
  /** How many avatars show before "+N". */
  max?: number;
}

/**
 * Overlapping avatars, at most `max` and then "+N". The hidden names stay readable to screen
 * readers. Renders nothing for no members.
 */
export function AvatarStack({ members, max = 3 }: AvatarStackProps) {
  const { shown, hidden } = splitOverflow(members, max);
  if (shown.length === 0) return null;
  return (
    <span role="group" aria-label="Assignees" className="flex items-center">
      {shown.map((member) => (
        <span key={member.id} className="-ml-1 flex rounded-full shadow-(--avatar-ring) first:ml-0">
          <Avatar member={member} />
        </span>
      ))}
      {hidden.length > 0 && (
        <>
          <span
            aria-hidden="true"
            className={`${AVATAR_SHAPE} -ml-1 bg-(--control-fill) text-fg-2 shadow-(--avatar-ring)`}
          >
            +{hidden.length}
          </span>
          <span className="sr-only">
            and {hidden.length} more: {hidden.map((member) => member.name).join(", ")}
          </span>
        </>
      )}
    </span>
  );
}
