export type DataErrorKind = "offline" | "forbidden" | "session_expired" | "missing" | "unknown";

export type DataAction = "load" | "create" | "move" | "save" | "delete" | "sample";

/**
 * A failed Supabase request, reduced to its HTTP status and Postgres or PostgREST code. The raw
 * message is deliberately not kept, so it cannot reach the UI or a log.
 */
export class DataRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(`Request failed with status ${String(status)}${code ? ` (${code})` : ""}`);
    this.name = "DataRequestError";
    this.status = status;
    this.code = code;
  }
}

/**
 * A write that reached the server but matched no row: the task was deleted elsewhere, or this tab
 * is no longer signed in as the guest who owns it. Retrying cannot help.
 */
export class TaskMissingError extends Error {
  constructor() {
    super("The task no longer exists");
    this.name = "TaskMissingError";
  }
}

/** Throws a {@link DataRequestError} for a failed supabase-js response. */
export function assertOk(response: { status: number; error: { code?: string } | null }): void {
  if (response.error) throw new DataRequestError(response.status, response.error.code ?? "");
}

/**
 * Classifies by connectivity, HTTP status and error code only. A status of 0 is how supabase-js
 * reports a request that never reached the server.
 */
export function classifyDataError(error: unknown, online: boolean): DataErrorKind {
  if (error instanceof TaskMissingError) return "missing";
  if (!online) return "offline";
  if (!(error instanceof DataRequestError)) return "unknown";
  if (error.status === 0) return "offline";
  if (error.code === "PGRST301" || error.status === 401) return "session_expired";
  if (error.code === "42501" || error.status === 403) return "forbidden";
  return "unknown";
}

const failed: Record<DataAction, string> = {
  load: "Could not load your board.",
  create: "Could not create the task.",
  move: "Could not save the move.",
  save: "Could not save the change.",
  delete: "Could not delete the task.",
  sample: "Could not load the sample board.",
};

const next: Record<DataAction, Record<DataErrorKind, string>> = {
  load: {
    offline: "Check your connection, then reload.",
    forbidden: "Your session cannot read this board. Reload the page.",
    session_expired: "Your session has expired. Reload the page.",
    missing: "Reload to try again.",
    unknown: "Reload to try again.",
  },
  create: {
    offline: "Check your connection and retry.",
    forbidden: "Your session cannot change this board. Reload the page.",
    session_expired: "Your session has expired. Reload the page, then retry.",
    missing: "Reload the page, then try again.",
    unknown: "Retry in a moment.",
  },
  move: {
    offline: "Check your connection and retry.",
    forbidden: "Your session cannot change this board. Reload the page.",
    session_expired: "Your session has expired. Reload the page, then retry.",
    missing: "",
    unknown: "Retry in a moment.",
  },
  sample: {
    offline: "Check your connection and retry.",
    forbidden: "Your session cannot change this board. Reload the page.",
    session_expired: "Your session has expired. Reload the page, then retry.",
    missing: "Reload the page, then try again.",
    unknown: "Retry in a moment.",
  },
  delete: {
    offline: "Check your connection and retry.",
    forbidden: "Your session cannot change this board. Reload the page.",
    session_expired: "Your session has expired. Reload the page, then retry.",
    missing: "",
    unknown: "Retry in a moment.",
  },
  save: {
    offline: "Check your connection and retry.",
    forbidden: "Your session cannot change this board. Reload the page.",
    session_expired: "Your session has expired. Reload the page, then retry.",
    missing: "",
    unknown: "Retry in a moment.",
  },
};

const MISSING_TASK = "This task no longer exists.";

/** Human copy for a failed action: what happened and what to do next. */
export function describeDataError(action: DataAction, kind: DataErrorKind): string {
  if (kind === "missing" && (action === "move" || action === "save")) return MISSING_TASK;
  return `${failed[action]} ${next[action][kind]}`;
}
