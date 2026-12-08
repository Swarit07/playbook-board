import { useCallback, useEffect, useState } from "react";
import { isTyping } from "../keys";
import { ToastCard } from "./ToastCard";
import { dismissToast, isUndo, useToasts, type Toast } from "./toastStore";

/** The bottom-center stack of toasts. Mount once, near the root of the app. */
export function Toaster() {
  const toasts = useToasts();
  // Dismissed toasts stay a moment to fade out where they were, then the stack closes up.
  const [leaving, setLeaving] = useState<Toast[]>([]);
  const [shown, setShown] = useState(toasts);
  if (shown !== toasts) {
    const gone = shown.filter((toast) => !toasts.some((next) => next.id === toast.id));
    setShown(toasts);
    if (gone.length > 0) setLeaving((current) => [...current, ...gone]);
  }
  const forget = useCallback((id: number) => {
    setLeaving((current) => current.filter((toast) => toast.id !== id));
  }, []);
  const stack = [
    ...toasts.map((toast) => ({ toast, leaving: false })),
    ...leaving.map((toast) => ({ toast, leaving: true })),
  ].sort((a, b) => a.toast.id - b.toast.id);

  // Ctrl or Cmd+Z runs the newest Undo while it shows, unless the keys are going into a field.
  useEffect(() => {
    const latest = toasts.findLast(isUndo);
    if (!latest) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
      if (event.altKey || event.shiftKey || isTyping(event.target)) return;
      event.preventDefault();
      latest.action.onAction();
      dismissToast(latest.id);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [toasts]);

  return (
    <section
      aria-label="Notifications"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-50 [body:has(#sidebar[data-phone-open])_&]:bottom-(--toaster-bottom-over-nav) flex flex-col items-center gap-2 px-4"
    >
      {stack.map(({ toast, leaving: going }) => (
        <ToastCard
          key={toast.id}
          toast={toast}
          leaving={going}
          onGone={going ? forget : undefined}
        />
      ))}
    </section>
  );
}
