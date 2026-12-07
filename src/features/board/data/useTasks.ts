import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { queryKeys } from "../../../lib/queryKeys";
import { fetchTasks } from "./api";
import { classifyDataError, describeDataError } from "./errors";
import type { BoardLoadError, Task } from "./types";

const NO_TASKS: Task[] = [];

/** The guest's whole board, loaded once and kept in the query cache. */
export function useTasks(): {
  tasks: Task[];
  isPending: boolean;
  error: BoardLoadError | null;
  reload: () => void;
} {
  const { data, isPending, error, refetch } = useQuery({
    queryKey: queryKeys.tasks(),
    queryFn: fetchTasks,
  });

  const loadError = useMemo<BoardLoadError | null>(() => {
    if (!error) return null;
    const kind = classifyDataError(error, navigator.onLine);
    return { kind, message: describeDataError("load", kind) };
  }, [error]);

  const reload = useCallback(() => {
    void refetch();
  }, [refetch]);

  return { tasks: data ?? NO_TASKS, isPending, error: loadError, reload };
}
