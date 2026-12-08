import { useQuery, type QueryKey } from "@tanstack/react-query";
import { useMemo } from "react";
import { classifyDataError, type DataErrorKind } from "../../board/data/errors";
import type { BoardLoadError } from "../../board/data/types";
import { TooManyRowsError } from "../../board/data/readAll";

/** What a read says when it fails. Never a title or a body. */
export interface ReadCopy {
  failed: string;
  /** For more rows than one read loads. */
  tooMany: string;
}

const NEXT: Record<DataErrorKind, string> = {
  offline: "Check your connection, then try again.",
  forbidden: "Your session cannot read this board. Reload the page.",
  session_expired: "Your session has expired. Reload the page.",
  missing: "Try again in a moment.",
  unknown: "Try again in a moment.",
};

/** Fixed copy for a failed read. */
export function describeReadError(copy: ReadCopy, error: unknown): BoardLoadError {
  if (error instanceof TooManyRowsError) return { kind: "unknown", message: copy.tooMany };
  const kind = classifyDataError(error, navigator.onLine);
  return { kind, message: `${copy.failed} ${NEXT[kind]}` };
}

/**
 * A read, loaded where the caller mounts it, with its error in fixed copy. The query's abort
 * signal reaches the request, so a cancelled fetch stops it. A failed read exposes
 * no rows from that attempt: its data stays undefined, or the last complete load.
 */
export function useRead<T>(
  queryKey: QueryKey,
  queryFn: (signal: AbortSignal) => Promise<T[]>,
  copy: ReadCopy,
) {
  const { data, isPending, error, refetch } = useQuery({
    queryKey,
    queryFn: ({ signal }) => queryFn(signal),
  });
  const loadError = useMemo(() => (error ? describeReadError(copy, error) : null), [copy, error]);
  return { data, isPending, error: loadError, reload: refetch };
}
