import { queryKeys } from "../../../lib/queryKeys";
import type { Member } from "../types";
import {
  deleteMember,
  deleteTaskAssignees,
  fetchMembers,
  fetchTaskAssignees,
  insertMember,
  readMember,
  updateMember,
  upsertTaskAssignees,
} from "./api";
import { useJoinWrites, type JoinConfig, type JoinWrites } from "./joinWrites";
import { useNamedRowWrites, type NamedRowConfig, type NamedRowWrites } from "./namedRowWrites";
import { memberNameSchema, newMemberSchema } from "./schemas";
import { TOO_MANY_ASSIGNMENTS, useJoinMap, useList } from "./useList";

const NO_MEMBERS: Member[] = [];

/** Said when the board has more members than one read loads. */
export const TOO_MANY_MEMBERS = "This board has more members than can be loaded.";

/** The guest's team, oldest first. */
export function useMembers() {
  const { data, ...state } = useList(queryKeys.members(), fetchMembers, TOO_MANY_MEMBERS);
  return { members: data ?? NO_MEMBERS, ...state };
}

/** Each task's assigned member ids. */
export function useTaskAssignees() {
  const { data, ...state } = useList(
    queryKeys.taskAssignees(),
    fetchTaskAssignees,
    TOO_MANY_ASSIGNMENTS,
  );
  return { assignees: useJoinMap(data), ...state };
}

const MEMBERS: NamedRowConfig = {
  kind: "members",
  listKey: queryKeys.members(),
  joinKey: queryKeys.taskAssignees(),
  newRow: newMemberSchema,
  name: memberNameSchema,
  uniqueNames: false,
  copy: {
    add: { failed: "Could not add the person.", gone: "This person no longer exists." },
    rename: { failed: "Could not rename the person.", gone: "This person no longer exists." },
    recolor: {
      failed: "Could not change the person's color.",
      gone: "This person no longer exists.",
    },
    remove: { failed: "Could not remove the person.", gone: "This person no longer exists." },
  },
  api: { insert: insertMember, update: updateMember, remove: deleteMember, read: readMember },
};

/** Add, rename and remove team members. Removing one also takes them off every task. */
export function useMemberWrites(): Pick<NamedRowWrites, "add" | "rename" | "remove"> {
  const { add, rename, remove } = useNamedRowWrites(MEMBERS);
  return { add, rename, remove };
}

const ASSIGNEES: JoinConfig = {
  kind: "assignees",
  listKind: "members",
  joinKey: queryKeys.taskAssignees(),
  listKey: queryKeys.members(),
  newRow: newMemberSchema,
  uniqueNames: false,
  copy: {
    set: {
      failed: "Could not save all of the assignee changes.",
      gone: "A person in this change no longer exists, so it was not fully saved.",
    },
    create: {
      failed: "Could not add the person.",
      gone: "A person in this change no longer exists, so it was not fully saved.",
    },
    attach: {
      failed: "Could not assign the new person to the task.",
      gone: "A person in this change no longer exists, so it was not fully saved.",
    },
  },
  api: {
    remove: deleteTaskAssignees,
    add: upsertTaskAssignees,
    insertRow: insertMember,
  },
};

/** Set a task's assignees, and add a new member straight onto a task. */
export function useAssigneeWrites(): JoinWrites {
  return useJoinWrites(ASSIGNEES);
}
