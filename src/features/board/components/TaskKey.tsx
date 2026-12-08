import { hasNumber } from "../data/types";

/** "PB-14", or a quiet placeholder while an optimistic row waits for its number (D11). */
export function TaskKey({
  number,
  className = "text-key text-fg-3",
}: {
  number: number;
  /** Size and colour; the key is mono everywhere. */
  className?: string;
}) {
  if (!hasNumber({ number })) {
    return (
      <span className={`font-mono ${className}`}>
        <span aria-hidden="true">PB-··</span>
        <span className="sr-only">Key pending</span>
      </span>
    );
  }
  return <span className={`font-mono ${className}`}>PB-{number}</span>;
}
