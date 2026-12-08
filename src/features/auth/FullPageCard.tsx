import { useEffect, useId, useRef, type ReactNode } from "react";

interface FullPageCardProps {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  /** An alert by default; a status for news that is not a problem. */
  role?: "alert" | "status";
}

/** The one action of a full-page card. */
export const CARD_ACTION =
  "touch-target h-(--control-height) cursor-pointer rounded-(--radius-control) border-0 bg-(--accent) px-4 text-(length:--text-control) font-(--weight-semibold) text-(--accent-ink) transition-transform duration-(--duration-press) ease-(--ease-out) outline-offset-(--focus-ring-offset) focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-(--focus-ring-color) active:scale-(--press-scale)";

/** The centered glass card for a page that cannot go on as it was. Announced as an alert. */
export function FullPageCard({ title, children, action, role = "alert" }: FullPageCardProps) {
  const titleId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Focus starts on the card's title, so a screen reader reads it and Tab reaches its action next.
  // The title is not a control, so it shows no focus ring; the card's controls keep theirs.
  useEffect(() => {
    titleRef.current?.focus();
  }, []);
  return (
    <main className="relative z-10 flex min-h-dvh items-center justify-center p-5 text-(--text-1)">
      <section
        role={role}
        aria-labelledby={titleId}
        className="flex w-full max-w-100 flex-col gap-4 rounded-(--radius-float) bg-(--float-fallback) p-(--pane-padding-lg) shadow-(--shadow-pane) supports-backdrop-filter:bg-(--float) supports-backdrop-filter:backdrop-filter-(--float-backdrop)"
      >
        <h1
          id={titleId}
          ref={titleRef}
          tabIndex={-1}
          className="m-0 text-(length:--text-pane-title) font-(--weight-semibold) leading-snug focus:outline-none"
        >
          {title}
        </h1>
        <div className="flex flex-col gap-2 text-(length:--text-body) leading-normal text-(--text-2)">
          {children}
        </div>
        {action}
      </section>
    </main>
  );
}
