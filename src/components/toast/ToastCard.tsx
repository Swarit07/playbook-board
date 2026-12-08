import { useEffect, useId, useRef, useState, type FocusEvent } from "react";
import { usesCommandKey } from "../keys";
import { dismissToast, isUndo, toastDuration, type Toast } from "./toastStore";

function SuccessIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      aria-hidden="true"
      className="size-4 shrink-0 text-(--success)"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function ErrorIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      aria-hidden="true"
      className="size-4 shrink-0 text-(--danger)"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.5v.01" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
      className="size-3.5"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

const focusRing =
  "outline-offset-(--focus-ring-offset) focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-(--focus-ring-color)";

/**
 * One toast. It closes itself after the toast duration, and the countdown pauses while the
 * pointer is over it or focus is inside it, then resumes with the time that was left.
 * Once dismissed it is `leaving`: it fades out, silent and inert, then calls `onGone`.
 */
export function ToastCard({
  toast,
  leaving = false,
  onGone,
}: {
  toast: Toast;
  leaving?: boolean;
  onGone?: (id: number) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const remaining = useRef(toastDuration(toast));
  const hintId = useId();
  const [commandKey] = useState(usesCommandKey);
  const undo = isUndo(toast);
  const paused = hovered || focused;

  useEffect(() => {
    if (!leaving) return;
    // A transition that never runs (a hidden tab) still ends: the fade's length, then gone.
    const ms = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--duration-toast-exit"),
    );
    const timer = setTimeout(
      () => {
        onGone?.(toast.id);
      },
      (Number.isFinite(ms) ? ms : 0) + 50,
    );
    return () => {
      clearTimeout(timer);
    };
  }, [leaving, onGone, toast.id]);

  useEffect(() => {
    if (paused || leaving) return;
    const startedAt = Date.now();
    const timer = setTimeout(() => {
      dismissToast(toast.id);
    }, remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt));
    };
  }, [paused, leaving, toast.id]);

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
  };

  return (
    <div
      role={leaving || toast.quiet ? undefined : toast.tone === "error" ? "alert" : "status"}
      aria-hidden={leaving ? true : undefined}
      inert={leaving}
      data-leaving={leaving ? "" : undefined}
      onTransitionEnd={(event) => {
        if (leaving && event.target === event.currentTarget && event.propertyName === "opacity") {
          onGone?.(toast.id);
        }
      }}
      onPointerEnter={() => {
        setHovered(true);
      }}
      onPointerLeave={() => {
        setHovered(false);
      }}
      onFocus={() => {
        setFocused(true);
      }}
      onBlur={onBlur}
      className={`pointer-events-auto flex min-h-(--control-height) max-w-full items-center gap-2.5 rounded-(--radius-card) bg-(--float-fallback) py-1.5 pr-1.5 pl-3 text-(length:--text-control) text-(--text-1) shadow-(--shadow-pane) transition-[opacity,translate] ease-(--ease-out) supports-backdrop-filter:bg-(--float) supports-backdrop-filter:backdrop-filter-(--float-backdrop) starting:translate-y-(--rise-popover) starting:opacity-0 ${leaving ? "duration-(--duration-toast-exit) opacity-0" : "duration-(--duration-popover)"}`}
    >
      {toast.tone === "error" ? <ErrorIcon /> : <SuccessIcon />}
      <span className="min-w-0">{toast.message}</span>
      {toast.action ? (
        <button
          type="button"
          onClick={() => {
            toast.action?.onAction();
            dismissToast(toast.id);
          }}
          {...(undo ? { "aria-keyshortcuts": "Meta+Z Control+Z", "aria-describedby": hintId } : {})}
          className={`pressable h-(--control-height-sm) shrink-0 cursor-pointer rounded-(--radius-control) border-0 bg-(--accent) px-3 font-(--weight-semibold) text-(--accent-ink) ${focusRing}`}
        >
          {toast.action.label}
        </button>
      ) : null}
      {undo ? (
        // Named in Undo's description; shown only where there is a keyboard to press it with.
        <kbd
          id={hintId}
          className="shrink-0 rounded-(--label-radius) bg-(--keycap-fill) px-1.5 py-0.5 font-mono text-(length:--text-label) text-(--text-2) pointer-coarse:hidden"
        >
          {commandKey ? "⌘Z" : "Ctrl Z"}
        </kbd>
      ) : null}
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => {
          dismissToast(toast.id);
        }}
        className={`pressable grid size-(--control-height-sm) shrink-0 cursor-pointer place-items-center rounded-(--radius-control) border-0 bg-transparent text-(--text-2) hover:text-(--text-1) ${focusRing}`}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
