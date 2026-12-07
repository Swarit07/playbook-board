import { useId, useLayoutEffect, useRef } from "react";
import type { LabelColor } from "../../../lib/colors";
import type { Member } from "../types";
import { AddMemberForm } from "./AddMemberForm";
import { MemberRow } from "./MemberRow";

interface TeamSectionProps {
  members: readonly Member[];
  onAdd: (member: { name: string; color: LabelColor }) => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
}

/**
 * The team: each member with Rename and Remove, and a form to add one. Remove asks nothing;
 * focus moves to the next member's Remove, or to the name field when none are left.
 */
export function TeamSection({ members, onAdd, onRename, onRemove }: TeamSectionProps) {
  const headingId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  /** Where a removed member was, until the list without it renders. */
  const removedAt = useRef<{ id: string; index: number } | null>(null);

  useLayoutEffect(() => {
    const removed = removedAt.current;
    if (!removed || members.some((member) => member.id === removed.id)) return;
    removedAt.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLElement>("[data-remove]") ?? [];
    const next = buttons[Math.min(removed.index, buttons.length - 1)];
    (next ?? nameRef.current)?.focus();
  }, [members]);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="m-0 text-control font-(--weight-semibold) text-fg-1">
        Team
      </h2>
      {members.length === 0 ? (
        <p className="m-0 text-meta text-fg-2">No team members yet.</p>
      ) : (
        <ul
          ref={listRef}
          aria-label="Team members"
          className="m-0 flex list-none flex-col gap-1 p-0"
        >
          {members.map((member, index) => (
            <MemberRow
              key={member.id}
              member={member}
              onRename={(name) => {
                onRename(member.id, name);
              }}
              onRemove={() => {
                removedAt.current = { id: member.id, index };
                onRemove(member.id);
              }}
            />
          ))}
        </ul>
      )}
      <AddMemberForm onAdd={onAdd} nameRef={nameRef} />
    </section>
  );
}
