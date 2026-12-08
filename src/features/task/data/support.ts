import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/queryKeys";
import { taskMutationKey } from "../../board/data/mutationSupport";
import { releaseLists, type WriteCopy } from "../../team/data/writeSupport";

/*
 * Subtask and comment writes sit under the task write key, so TanStack Query's prefix matching
 * gives them the task write scope: they reach the server in the order they were made, task writes
 * included. The leave-page prompt counts them for the same reason. Their variables carry the
 * task's id as `id`, so the drawer's save indicator shows them for that task only.
 */

export const subtaskWriteKey = [...taskMutationKey, "subtasks"] as const;
export const commentWriteKey = [...taskMutationKey, "comments"] as const;

/** What each write says when it fails, and when what it acted on is gone. Never a title or body. */
export const SUBTASK_COPY = {
  add: {
    failed: "Could not add the subtask.",
    gone: "Could not add the subtask. Reload the page, then try again.",
  },
  edit: {
    failed: "Could not save the change to the subtask.",
    gone: "This subtask no longer exists.",
  },
  remove: {
    failed: "Could not remove the subtask.",
    gone: "This subtask no longer exists.",
  },
  move: {
    failed: "Could not move the subtask.",
    gone: "This subtask no longer exists.",
  },
} satisfies Record<string, WriteCopy>;

export const COMMENT_COPY: WriteCopy = {
  failed: "Could not send the comment.",
  gone: "Could not send the comment. Reload the page, then try again.",
};

/**
 * After a subtask write settles: refetch the subtasks once no other write holds them, and the
 * task's activity, which the database's trigger writes for adds, renames, checks and removals.
 */
export function settleSubtaskWrite(client: QueryClient, taskId: string): void {
  releaseLists(client, [queryKeys.subtasks()]);
  void client.invalidateQueries({ queryKey: queryKeys.taskActivity(taskId) });
}
