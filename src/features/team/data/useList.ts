import { useQuery, type QueryKey } from "@tanstack/react-query";
import { useMemo } from "react";
import { classifyDataError, describeDataError } from "../../board/data/errors";
import type { BoardLoadError } from "../../board/data/types";
import type { JoinRow } from "./writeSupport";

/** A whole table, loaded once where the caller mounts it, with its load error in fixed copy. */
export function useList<T>(queryKey: QueryKey, queryFn: () => Promise<T[]>) {
  const { data, isPending, error, refetch } = useQuery({ queryKey, queryFn });
  const loadError = useMemo<BoardLoadError | null>(() => {
    if (!error) return null;
    const kind = classifyDataError(error, navigator.onLine);
    return { kind, message: describeDataError("load", kind) };
  }, [error]);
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
