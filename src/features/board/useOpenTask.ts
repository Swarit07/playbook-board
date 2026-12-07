import { useCallback } from "react";
import { useSearchParams } from "react-router";

const OPEN_TASK = "task";

/**
 * The open task lives in the URL (`?task=<id>`), so a refresh or a shared link restores it and
 * Back closes it. Opening pushes a history entry.
 */
export function useOpenTask(): (id: string) => void {
  const [, setSearchParams] = useSearchParams();
  return useCallback(
    (id: string) => {
      setSearchParams((params) => {
        const next = new URLSearchParams(params);
        next.set(OPEN_TASK, id);
        return next;
      });
    },
    [setSearchParams],
  );
}
