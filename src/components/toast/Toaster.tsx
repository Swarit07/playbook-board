import { ToastCard } from "./ToastCard";
import { useToasts } from "./toastStore";

/** The bottom-center stack of toasts. Mount once, near the root of the app. */
export function Toaster() {
  const toasts = useToasts();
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
