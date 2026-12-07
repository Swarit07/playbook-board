import { hasTaskKey } from "./hasTaskKey";

/** "PB-14", or a quiet placeholder while an optimistic row waits for its number (D11). */
export function TaskKey({ number }: { number: number | null | undefined }) {
  if (!hasTaskKey(number)) {
    return (
      <span className="font-mono text-key text-fg-3">
        <span aria-hidden="true">PB-··</span>
        <span className="sr-only">Key pending</span>
      </span>
    );
  }
  return <span className="font-mono text-key text-fg-3">PB-{number}</span>;
}
