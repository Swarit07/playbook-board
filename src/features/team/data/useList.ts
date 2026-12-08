import { useQuery, type QueryKey } from "@tanstack/react-query";
import { useMemo } from "react";
import { describeLoadError } from "../../board/data/readAll";
import type { BoardLoadError } from "../../board/data/types";
import type { JoinRow } from "./writeSupport";

/** Said when the board's tasks have more members or labels than one read loads. */
export const TOO_MANY_ASSIGNMENTS = "This board has more assignments than can be loaded.";

/**
 * A whole table, loaded once where the caller mounts it, with its load error in fixed copy:
 * `tooMany` when it has more rows than one read loads. The read gets the query's abort signal.
 */
export function useList<T>(
  queryKey: QueryKey,
  queryFn: (signal: AbortSignal) => Promise<T[]>,
  tooMany: string,
) {
  const { data, isPending, error, refetch } = useQuery({
    queryKey,
    queryFn: ({ signal }) => queryFn(signal),
  });
  const loadError = useMemo<BoardLoadError | null>(
    () => (error ? describeLoadError(error, tooMany) : null),
    [error, tooMany],
  );
  return { data, isPending, error: loadError, reload: refetch };
}

const NONE: ReadonlyMap<string, readonly string[]> = new Map();

/** A join table as the components take it: task id to its member or label ids. */
export function useJoinMap(rows: readonly JoinRow[] | undefined) {
  return useMemo(() => {
    if (!rows) return NONE;
    const map = new Map<string, string[]>();
    for (const { taskId, refId } of rows) map.set(taskId, [...(map.get(taskId) ?? []), refId]);
    return map;
  }, [rows]);
}
