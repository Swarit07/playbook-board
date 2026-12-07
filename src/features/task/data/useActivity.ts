import { useMemo } from "react";
import { queryKeys } from "../../../lib/queryKeys";
import type { ActivityRow } from "../types";
import { fetchActivity } from "./api";
import { useRead, type ReadCopy } from "./useRead";

const COPY: ReadCopy = {
  failed: "Could not load the activity.",
  tooMany: "This task has more activity than can be loaded.",
};

const NONE: readonly ActivityRow[] = [];

/** Newest first; rows written in the same instant newest id first, the order they were written. */
const newestFirst = (a: ActivityRow, b: ActivityRow) =>
  a.created_at === b.created_at ? b.id - a.id : a.created_at < b.created_at ? 1 : -1;

/**
 * One task's history, loaded when a caller mounts it (the drawer, when it opens). The client
 * never writes it: the database's triggers do, and writes that they record refetch it.
 */
export function useTaskActivity(taskId: string) {
  const { data, isPending, error, reload } = useRead(
    queryKeys.taskActivity(taskId),
    (signal) => fetchActivity(taskId, signal),
    COPY,
  );
  const activity = useMemo(() => (data ? [...data].sort(newestFirst) : NONE), [data]);
  return { activity, isPending, error, reload };
}
