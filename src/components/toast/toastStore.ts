import { useSyncExternalStore } from "react";

/** How long a toast stays up. Mirrors `--duration-toast` in tokens.css. */
export const TOAST_DURATION_MS = 4500;

/** How long an Undo toast stays up: long enough to reach it, or press its shortcut. */
export const UNDO_TOAST_DURATION_MS = 10_000;

const MAX_TOASTS = 3;

export type ToastTone = "success" | "error";

export interface ToastAction {
  /** A verb such as "Retry" or "Undo". */
  label: string;
  onAction: () => void;
}

export interface Toast {
  id: number;
  tone: ToastTone;
  message: string;
  action?: ToastAction;
  /** Shown but not announced, because a live region on screen already says it. */
  quiet?: boolean;
}

/** An Undo toast: it lasts longer, and Ctrl or Cmd+Z runs it. */
export const isUndo = (toast: Toast): toast is Toast & { action: ToastAction } =>
  toast.action?.label === "Undo";

/** How long this toast stays up. */
export const toastDuration = (toast: Toast) =>
  isUndo(toast) ? UNDO_TOAST_DURATION_MS : TOAST_DURATION_MS;

let toasts: readonly Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function publish(next: readonly Toast[]) {
  toasts = next;
  for (const listener of listeners) listener();
}

/** Shows a toast and returns its id. The oldest is dropped beyond three. */
export function showToast(toast: Omit<Toast, "id">): number {
  const id = nextId;
  nextId += 1;
  publish([...toasts, { ...toast, id }].slice(-MAX_TOASTS));
  return id;
}

export function dismissToast(id: number): void {
  if (toasts.some((toast) => toast.id === id)) {
    publish(toasts.filter((toast) => toast.id !== id));
  }
}

export function dismissAllToasts(): void {
  if (toasts.length > 0) publish([]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useToasts(): readonly Toast[] {
  return useSyncExternalStore(
    subscribe,
    () => toasts,
    () => toasts,
  );
}
