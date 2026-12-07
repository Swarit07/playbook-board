import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import * as z from "zod";

const OPEN_TASK = "task";

const taskIdSchema = z.uuid();

/** History state on an entry the app pushed by opening a task, so closing can go back to it. */
interface OpenedState {
  openedTask: string;
}

function openedTaskOf(state: unknown): string | null {
  if (typeof state !== "object" || state === null) return null;
  const { openedTask } = state as Partial<OpenedState>;
  return typeof openedTask === "string" ? openedTask : null;
}

export interface TaskInUrl {
  /** The `?task=` value, only once it is a valid UUID. Never shown: look it up in the cache. */
  id: string | null;
  /** A `?task=` value is present but is not a UUID. */
  malformed: boolean;
  /** Opens a task: pushes a history entry, or replaces when a task is already open. */
  open: (id: string) => void;
  /** Closes the drawer: back one entry when the app pushed it, so Back never reopens it. */
  close: () => void;
  /** Removes `?task=` without a new entry, for a value that leads nowhere. */
  drop: () => void;
}

/**
 * The open task lives in the URL (`?task=<id>`), so a refresh or a shared link restores it and
 * Back closes it. The raw value is validated here and never reflected into the page.
 */
export function useOpenTask(): TaskInUrl {
  const [params, setSearchParams] = useSearchParams();
  const location = useLocation();
  const state: unknown = location.state;
  const navigate = useNavigate();
  const raw = params.get(OPEN_TASK);
  const parsed = raw === null ? null : taskIdSchema.safeParse(raw);
  const id = parsed?.success ? parsed.data : null;
  const pushedHere = id !== null && openedTaskOf(state) === id;

  const without = useCallback((current: URLSearchParams) => {
    const next = new URLSearchParams(current);
    next.delete(OPEN_TASK);
    return next;
  }, []);

  const open = useCallback(
    (taskId: string) => {
      const replacing = raw !== null;
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set(OPEN_TASK, taskId);
          return next;
        },
        // Switching tasks keeps one entry; it still counts as pushed when the first one was.
        replacing
          ? { replace: true, state: openedTaskOf(state) ? { openedTask: taskId } : null }
          : { state: { openedTask: taskId } },
      );
    },
    [raw, setSearchParams, state],
  );

  /** The history entry already being closed: the drawer can ask twice before history moves. */
  const closing = useRef<string | null>(null);
  useEffect(() => {
    closing.current = null;
  }, [location.key]);
  const removeParam = useCallback(() => {
    setSearchParams(without, { replace: true });
  }, [setSearchParams, without]);

  /** Removes `?task=` in place. Skipped while this entry is already being closed. */
  const drop = useCallback(() => {
    if (closing.current === location.key) return;
    closing.current = location.key;
    removeParam();
  }, [location.key, removeParam]);

  const close = useCallback(() => {
    if (closing.current === location.key) return;
    closing.current = location.key;
    if (pushedHere) {
      void navigate(-1);
      return;
    }
    removeParam();
  }, [location.key, navigate, pushedHere, removeParam]);

  return { id, malformed: raw !== null && id === null, open, close, drop };
}
