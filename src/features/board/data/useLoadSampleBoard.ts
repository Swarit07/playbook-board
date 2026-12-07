import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import { showToast } from "../../../components/toast/toastStore";
import { todayLocal } from "../../../lib/dates";
import { queryKeys } from "../../../lib/queryKeys";
import { rememberDemoTasks } from "../demoTasks";
import { sampleRows } from "../sampleBoard";
import { hasOtherTasks, insertTasks } from "./api";
import { TaskMissingError } from "./errors";
import { isPendingDelete, pendingDeletes } from "./pendingDeletes";
import { invalidateAfter, rollBack, taskMutationKey, writeOptimistically } from "./mutationSupport";
import { sampleRowsSchema, type SampleRows } from "./schemas";
import { NO_NUMBER_YET, type Task } from "./types";

const sampleKey = [...taskMutationKey, "sample"] as const;

/** Said when a load ends without adding anything because the board is no longer empty. */
const ALREADY_HAS_TASKS = "The board already has tasks, so the sample board was not added.";

/** The optimistic task shown for a sample row until the saved rows arrive. */
function optimistic(row: SampleRows[number], now: string): Task {
  return { ...row, user_id: "", number: NO_NUMBER_YET, created_at: now, updated_at: now };
}

/**
 * Loads the sample board (D15): every sample task shows at once and all are saved in one request,
 * a task write like any other. A call while one is under way, or once the board has a task that is
 * not waiting to be deleted, does nothing, so a double click cannot load it twice. Before the
 * insert the server is asked whether the guest has any task, so a board filled in another tab is
 * left alone and refetched. Retry goes through the same checks and sends the same rows with the
 * same ids, so a load that was saved but not answered ends saved, not doubled. Once saved, the ids
 * are remembered in this browser for the "Demo data" tag.
 */
export function useLoadSampleBoard(): { load: () => void; isLoading: boolean } {
  const client = useQueryClient();
  const isLoading = useIsMutating({ mutationKey: sampleKey }) > 0;
  /** Set on the first call, before React has rendered the pending state. */
  const loading = useRef(false);

  const { mutate } = useMutation({
    mutationKey: sampleKey,
    /** The guest the rows were saved for, or null when the guest already had tasks. */
    mutationFn: async (rows: SampleRows): Promise<string | null> => {
      // A task waiting to be deleted is still on the server until its toast goes; it counts as gone.
      const leaving = pendingDeletes(client)
        .entries()
        .map(([id]) => id);
      if (await hasOtherTasks([...rows.map((row) => row.id), ...leaving])) return null;
      return insertTasks(rows);
    },
    onMutate: (rows) => {
      const ids = new Set(rows.map((row) => row.id));
      const now = new Date().toISOString();
      return writeOptimistically(client, (tasks) => [
        ...tasks.filter((task) => !ids.has(task.id)),
        ...rows.map((row) => optimistic(row, now)),
      ]);
    },
    onSuccess: (guestId, rows, snapshot) => {
      if (guestId === null) {
        // Nothing was added: take the sample back off; the refetch shows the guest's own tasks.
        if (snapshot.previous) client.setQueryData(queryKeys.tasks(), snapshot.previous);
        showToast({ tone: "success", message: ALREADY_HAS_TASKS });
        return;
      }
      rememberDemoTasks(
        guestId,
        rows.map((row) => row.id),
      );
    },
    onError: (error, rows, snapshot) => {
      const retry = () => {
        start(rows);
      };
      rollBack(client, snapshot, error, "sample", error instanceof TaskMissingError ? null : retry);
    },
    onSettled: (_data, _error, rows) => {
      loading.current = false;
      invalidateAfter(client, rows[0]?.id ?? "");
    },
  });

  /**
   * Sends the rows unless a load is under way or the board has a task of its own: pending deletes
   * count as gone, and so do these rows, which an unanswered attempt may have saved.
   */
  const start = useCallback(
    (rows: SampleRows) => {
      const sample = new Set(rows.map((row) => row.id));
      const board = client.getQueryData<Task[]>(queryKeys.tasks()) ?? [];
      const hasOwn = board.some(
        (task) => !sample.has(task.id) && !isPendingDelete(client, task.id),
      );
      if (loading.current || hasOwn) return;
      loading.current = true;
      mutate(rows);
    },
    [client, mutate],
  );

  const load = useCallback(() => {
    start(sampleRowsSchema.parse(sampleRows(todayLocal())));
  }, [start]);

  return { load, isLoading };
}
