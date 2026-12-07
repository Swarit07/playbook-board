import { useSyncExternalStore } from "react";

/** How long a toast stays up. Mirrors `--duration-toast` in tokens.css. */
export const TOAST_DURATION_MS = 4500;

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
}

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
