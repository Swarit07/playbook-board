import { Avatar } from "../../../components/Avatar";
import { AvatarStack } from "../../../components/AvatarStack";
import { MultiPicker } from "../../../components/MultiPicker";
import { MEMBER_NAME_MAX } from "../../../lib/names";
import type { Member } from "../../team/types";

interface AssigneePickerProps {
  members: readonly Member[];
  selectedIds: readonly string[];
  onChange: (ids: string[]) => void;
  onCreate: (name: string) => void;
  /** Set while the team cannot be used yet: the picker is disabled and says why. */
  status?: "loading" | "unavailable";
}

/** The task's assignees: avatars on the trigger, a searchable list of the team in the popup. */
export function AssigneePicker({
  members,
  selectedIds,
  onChange,
  onCreate,
  status,
}: AssigneePickerProps) {
  return (
    <MultiPicker
      {...(status ? { status } : {})}
      label="Assignees"
      entries={members}
      selectedIds={selectedIds}
      onChange={onChange}
      onCreate={onCreate}
      maxName={MEMBER_NAME_MAX}
      emptyText="No team members yet. Type a name to add one."
      searchPlaceholder="Find or add a member"
      renderValue={(chosen) => <AvatarStack members={chosen} />}
      renderEntry={(member) => (
        <>
          <Avatar member={member} />
          <span className="min-w-0 truncate">{member.name}</span>
        </>
      )}
    />
  );
}
