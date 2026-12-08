import { useEffect } from "react";
import { isTyping } from "../keys";
import { ToastCard } from "./ToastCard";
import { dismissToast, isUndo, useToasts } from "./toastStore";

/** The bottom-center stack of toasts. Mount once, near the root of the app. */
export function Toaster() {
  const toasts = useToasts();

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
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </section>
  );
}
