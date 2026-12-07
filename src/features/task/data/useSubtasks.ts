import { useMemo } from "react";
import { queryKeys } from "../../../lib/queryKeys";
import type { Subtask } from "../types";
import { fetchSubtasks } from "./api";
import { byPosition } from "./planMove";
import { useRead, type ReadCopy } from "./useRead";

export interface SubtaskProgress {
  done: number;
  total: number;
}

const COPY: ReadCopy = {
  failed: "Could not load the subtasks.",
  tooMany: "This board has more subtasks than can be loaded.",
};

/**
 * Every task's subtasks, loaded with the board: each task's list in position order, and how many
 * of them are done, for the cards. Tasks with no subtasks are not in either map.
 */
export function useSubtasks() {
  const { data, isPending, error, reload } = useRead(queryKeys.subtasks(), fetchSubtasks, COPY);
  const byTask = useMemo<ReadonlyMap<string, readonly Subtask[]>>(() => {
    const map = new Map<string, Subtask[]>();
    for (const row of data ?? []) {
      const rows = map.get(row.task_id);
      if (rows) rows.push(row);
      else map.set(row.task_id, [row]);
    }
    for (const rows of map.values()) rows.sort(byPosition);
    return map;
  }, [data]);
  const progress = useMemo<ReadonlyMap<string, SubtaskProgress>>(() => {
    const map = new Map<string, SubtaskProgress>();
    for (const [taskId, rows] of byTask) {
      map.set(taskId, { done: rows.filter((row) => row.is_done).length, total: rows.length });
    }
    return map;
  }, [byTask]);
  return { byTask, progress, isPending, error, reload };
}
