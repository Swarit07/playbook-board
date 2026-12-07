import { useEffect, useId, useRef, type ReactNode } from "react";

interface FullPageCardProps {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}

/** The centered glass card for a launch that cannot continue. Announced as an alert. */
export function FullPageCard({ title, children, action }: FullPageCardProps) {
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
        role="alert"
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
