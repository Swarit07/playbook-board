import { useMemo } from "react";
import { queryKeys } from "../../../lib/queryKeys";
import type { Comment } from "../types";
import { fetchComments } from "./api";
import { useRead, type ReadCopy } from "./useRead";

const COPY: ReadCopy = {
  failed: "Could not load the comments.",
  tooMany: "This task has more comments than can be loaded.",
};

const NONE: readonly Comment[] = [];

/** Oldest first; comments made in the same instant by id, so the order never flickers. */
const oldestFirst = (a: Comment, b: Comment) =>
  a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1;

/** One task's comments, loaded when a caller mounts it (the drawer, when it opens). */
export function useTaskComments(taskId: string) {
  const { data, isPending, error, reload } = useRead(
    queryKeys.taskComments(taskId),
    (signal) => fetchComments(taskId, signal),
    COPY,
  );
  const comments = useMemo(() => (data ? [...data].sort(oldestFirst) : NONE), [data]);
  return { comments, isPending, error, reload };
}
