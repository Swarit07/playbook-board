import type { ComponentPropsWithRef, ReactNode } from "react";

interface IconButtonProps extends Omit<ComponentPropsWithRef<"button">, "aria-label" | "title"> {
  /** The accessible name, also shown as the tooltip. */
  label: string;
  children: ReactNode;
}

/**
 * An icon-only button: always named, always with a tooltip (design system section 8).
 * At least 24 px, and 44 px under a coarse pointer. Callers that must not grow their row
 * under a coarse pointer pull it back with a negative block margin.
 */
export function IconButton({ label, children, className = "", ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={[
        "control grid min-h-(--target-min) min-w-(--target-min) flex-none cursor-pointer place-items-center rounded-control border-0 p-0",
        "pointer-coarse:min-h-(--target-touch) pointer-coarse:min-w-(--target-touch)",
        className,
      ].join(" ")}
      {...props}
    >
      {children}
    </button>
  );
}
