import { useId, useMemo } from "react";
import { BUTTON_SECONDARY } from "../../../components/fields";
import { Timestamp } from "../../../components/Timestamp";
import { useNow } from "../../../components/useNow";
import { STATUSES } from "../../board/components/statuses";
import { describeActivity, type ActivityNames } from "../activity";
import type { ActivityRow } from "../types";

interface ActivityProps {
  activity: readonly ActivityRow[];
  isPending: boolean;
  /** What went wrong and what to do; null when the timeline loaded. */
  error: string | null;
  onRetry: () => void;
  /** Fixed in tests; otherwise the clock, refreshed each minute. */
  now?: Date;
}

const names: ActivityNames = {
  status: (id) => STATUSES.find((status) => status.id === id)?.name ?? "another column",
};

/** Newest first; rows written in the same instant keep the order they were written in. */
const newestFirst = (a: ActivityRow, b: ActivityRow) =>
  a.created_at === b.created_at ? b.id - a.id : a.created_at < b.created_at ? 1 : -1;

/** The task's history as sentences, newest first, with loading, empty and error states. */
export function Activity({ activity, isPending, error, onRetry, now }: ActivityProps) {
  const clock = useNow();
  const headingId = useId();
  const sorted = useMemo(() => [...activity].sort(newestFirst), [activity]);

  let body;
  if (isPending) {
    body = <p className="m-0 text-meta text-fg-3">Loading activity…</p>;
  } else if (error) {
    body = (
      <div role="alert" className="flex flex-col items-start gap-2 text-meta text-fg-2">
        <p className="m-0">{error}</p>
        <button type="button" className={BUTTON_SECONDARY} onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  } else if (sorted.length === 0) {
    body = <p className="m-0 text-meta text-fg-3">No activity yet</p>;
  } else {
    body = (
      <ol aria-label="Activity" className="m-0 flex list-none flex-col gap-2.5 p-0">
        {sorted.map((row) => (
          <li key={row.id} className="flex items-baseline gap-2 text-control text-fg-2">
            <span
              aria-hidden="true"
              className="size-1.25 flex-none -translate-y-0.5 rounded-full bg-fg-faint"
            />
            <span data-sentence className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {describeActivity(row, names)}
            </span>
            <Timestamp iso={row.created_at} now={now ?? clock} />
          </li>
        ))}
      </ol>
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      aria-busy={isPending}
      className="flex flex-col gap-2.5 border-t border-(--divider) pt-3.5"
    >
      <h3 id={headingId} className="m-0 text-meta font-(--weight-semibold) text-fg-2">
        Activity
      </h3>
      {body}
    </section>
  );
}
