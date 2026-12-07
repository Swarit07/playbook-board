import { useEffect, useRef, useState } from "react";
import { Avatar } from "../../../components/Avatar";
import { IconButton } from "../../../components/IconButton";
import { InlineRename } from "../../../components/InlineRename";
import { PencilIcon, TrashIcon } from "../../../components/icons";
import { MEMBER_NAME_MAX } from "../../../lib/names";
import type { Member } from "../types";

interface MemberRowProps {
  member: Member;
  onRename: (name: string) => void;
  onRemove: () => void;
}

/** One member: avatar and name, with Rename (in place) and Remove. */
export function MemberRow({ member, onRename, onRemove }: MemberRowProps) {
  const [editing, setEditing] = useState(false);
  const renameRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (editing || !returnFocus.current) return;
    returnFocus.current = false;
    renameRef.current?.focus();
  }, [editing]);

  return (
    <li className="flex min-h-(--control-height) items-center gap-2" data-member-id={member.id}>
      <Avatar member={member} />
      {editing ? (
        <InlineRename
          name={member.name}
          max={MEMBER_NAME_MAX}
          onSave={onRename}
          onDone={() => {
            returnFocus.current = true;
            setEditing(false);
          }}
        />
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate text-control text-fg-1">{member.name}</span>
          <IconButton
            ref={renameRef}
            label={`Rename ${member.name}`}
            className="bg-transparent text-fg-2"
            onClick={() => {
              setEditing(true);
            }}
          >
            <PencilIcon />
          </IconButton>
          <IconButton
            label={`Remove ${member.name}`}
            data-remove
            className="bg-transparent text-fg-2"
            onClick={onRemove}
          >
            <TrashIcon />
          </IconButton>
        </>
      )}
    </li>
  );
}
