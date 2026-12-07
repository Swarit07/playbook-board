import { exactTime, relativeTime } from "../lib/dates";

/** A relative time ("5 minutes ago") with the exact time as its tooltip and for screen readers. */
export function Timestamp({ iso, now }: { iso: string; now: Date }) {
  const exact = exactTime(iso);
  return (
    <time dateTime={iso} title={exact} className="font-mono text-key whitespace-nowrap text-fg-3">
      <span aria-hidden="true">{relativeTime(iso, now)}</span>
      <span className="sr-only">{exact}</span>
    </time>
  );
}
