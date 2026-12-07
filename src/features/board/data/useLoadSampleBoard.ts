import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import { todayLocal } from "../../../lib/dates";
import { queryKeys } from "../../../lib/queryKeys";
import { rememberDemoTasks } from "../demoTasks";
import { sampleRows } from "../sampleBoard";
import { insertTasks } from "./api";
import { TaskMissingError } from "./errors";
import { invalidateAfter, rollBack, taskMutationKey, writeOptimistically } from "./mutationSupport";
import { sampleRowsSchema, type SampleRows } from "./schemas";
import { NO_NUMBER_YET, type Task } from "./types";

const sampleKey = [...taskMutationKey, "sample"] as const;

/** The optimistic task shown for a sample row until the saved rows arrive. */
function optimistic(row: SampleRows[number], now: string): Task {
  return { ...row, user_id: "", number: NO_NUMBER_YET, created_at: now, updated_at: now };
}

/**
 * Loads the sample board (D15): every sample task shows at once and all are saved in one request,
 * a task write like any other. A call while one is under way, or once the board has any task,
 * does nothing, so a double click cannot load it twice. Retry sends the
 * same rows with the same ids, so a load that was saved but not answered ends saved, not doubled.
 * Once saved, the ids are remembered in this browser for the "Demo data" tag.
 */
export function useLoadSampleBoard(): { load: () => void; isLoading: boolean } {
  const client = useQueryClient();
  const isLoading = useIsMutating({ mutationKey: sampleKey }) > 0;
  /** Set on the first call, before React has rendered the pending state. */
  const loading = useRef(false);

  const { mutate } = useMutation({
    mutationKey: sampleKey,
    mutationFn: (rows: SampleRows) => insertTasks(rows),
    onMutate: (rows) => {
      const ids = new Set(rows.map((row) => row.id));
      const now = new Date().toISOString();
      return writeOptimistically(client, (tasks) => [
        ...tasks.filter((task) => !ids.has(task.id)),
        ...rows.map((row) => optimistic(row, now)),
      ]);
    },
    onSuccess: (guestId, rows) => {
      rememberDemoTasks(
        guestId,
        rows.map((row) => row.id),
      );
    },
    onError: (error, rows, snapshot) => {
      const retry = () => {
        mutate(rows);
      };
      rollBack(client, snapshot, error, "sample", error instanceof TaskMissingError ? null : retry);
    },
    onSettled: (_data, _error, rows) => {
      loading.current = false;
      invalidateAfter(client, rows[0]?.id ?? "");
    },
  });

  const load = useCallback(() => {
    const board = client.getQueryData<Task[]>(queryKeys.tasks()) ?? [];
    if (loading.current || board.length > 0) return;
    loading.current = true;
    mutate(sampleRowsSchema.parse(sampleRows(todayLocal())));
  }, [client, mutate]);

  return { load, isLoading };
}
