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

/**
 * Where opening a task goes, from the current query and history state: the one rule for every
 * place that opens a task. From no open task it pushes an entry marked as opened here, so closing
 * can go back. Switching tasks replaces the entry and keeps the mark only if the entry had it: an
 * entry the app did not push, such as a shared link, must never be closed by going back, which
 * could leave the app. `extra` adds to the state, such as a just-created task.
 */
export function openTaskTarget(
  current: URLSearchParams,
  state: unknown,
  taskId: string,
  extra: Record<string, string> = {},
): { search: URLSearchParams; replace: boolean; state: Record<string, string> | null } {
  const replace = current.has(OPEN_TASK);
  const search = new URLSearchParams(current);
  search.set(OPEN_TASK, taskId);
  const marked = !replace || openedTaskOf(state) !== null;
  const next = { ...(marked ? { openedTask: taskId } : {}), ...extra };
  return { search, replace, state: Object.keys(next).length > 0 ? next : null };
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

  /** The history entry already being closed: the drawer can ask twice before history moves. */
  const closing = useRef<string | null>(null);
  /** A task asked for while a close was still moving history back: opened once it has. */
  const pendingOpen = useRef<string | null>(null);

  const open = useCallback(
    (taskId: string) => {
      // A Back is in flight and would land after this, closing what was just opened.
      if (closing.current === location.key) {
        pendingOpen.current = taskId;
        return;
      }
      const target = openTaskTarget(params, state, taskId);
      setSearchParams(target.search, { replace: target.replace, state: target.state });
    },
    [location.key, params, setSearchParams, state],
  );

  const latestOpen = useRef(open);
  useEffect(() => {
    latestOpen.current = open;
  });
  useEffect(() => {
    closing.current = null;
    const next = pendingOpen.current;
    pendingOpen.current = null;
    if (next !== null) latestOpen.current(next);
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
