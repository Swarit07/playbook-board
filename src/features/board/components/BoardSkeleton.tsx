import { STATUSES } from "./statuses";
import "./skeleton.css";

const CARDS = [
  { key: "first", height: "h-(--skeleton-card-height)" },
  { key: "second", height: "h-(--skeleton-card-height)" },
  { key: "third", height: "h-(--skeleton-card-height-short)" },
];

/**
 * Four columns of three shimmering cards, built from the same column box as the real board
 * so nothing moves when tasks arrive. The shimmer stops under reduced motion.
 */
export function BoardSkeleton() {
  return (
    <>
      <p role="status" aria-label="Loading tasks" className="sr-only">
        Loading tasks
      </p>
      <div data-testid="board-skeleton" aria-hidden="true" className="contents">
        {STATUSES.map((status) => (
          <div
            key={status.id}
            data-skeleton-column
            className="flex min-h-(--column-min-height) snap-start flex-col gap-(--card-gap) rounded-float bg-well p-(--column-padding) shadow-(--well-ring)"
          >
            <div className="flex h-(--column-header-height) flex-none items-center px-2">
              <div className="skeleton-shimmer h-(--skeleton-title-height) w-2/5 rounded-(--status-radius)" />
            </div>
            {CARDS.map(({ key, height }) => (
              <div
                key={key}
                data-skeleton-card
                className={`skeleton-shimmer rounded-card ${height}`}
              />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
