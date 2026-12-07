import type { Label } from "../../../src/features/labels/types";
import type { Member } from "../../../src/features/team/types";

let nextId = 0;

/** A saved team member; override what the test cares about. */
export function makeMember(overrides: Partial<Member> = {}): Member {
  nextId += 1;
  return {
    id: `m${String(nextId)}`,
    name: `Member ${String(nextId)}`,
    color: "blue",
    created_at: "2026-12-01T00:00:00Z",
    user_id: "guest-1",
    ...overrides,
  };
}

/** A saved label; override what the test cares about. */
export function makeLabel(overrides: Partial<Label> = {}): Label {
  nextId += 1;
  return {
    id: `l${String(nextId)}`,
    name: `Label ${String(nextId)}`,
    color: "violet",
    created_at: "2026-12-01T00:00:00Z",
    user_id: "guest-1",
    ...overrides,
  };
}
