import { useId } from "react";
import { formatDay } from "../../../lib/dates";
import type { Task } from "../../board/data/types";
import { openTasks } from "../openTasks";
import { AXIS, CAPTION, KPI, PANE, WELL } from "./styles";

const VIEW_W = 240;
const VIEW_H = 90;
/** The line's top and bottom inside the chart, leaving room for the end dot. */
const TOP = 16;
const BOTTOM = 82;

/** Open tasks: the count, done and percent complete, and the last five days of growth. */
export function OpenTasksPane({ tasks, today }: { tasks: readonly Task[]; today: string }) {
  const numbers = openTasks(tasks, today);
  const gradientId = useId();
  const year = Number(today.slice(0, 4));
  const day = (date: string) => formatDay(date, year);
  const points = numbers.growth;
  const first = points[0];
  const last = points.at(-1);
  const middle = points[Math.floor(points.length / 2)];
  const peak = Math.max(...points.map((point) => point.count), 1);
  const xy = points.map((point, index) => [
    (index / Math.max(points.length - 1, 1)) * VIEW_W,
    BOTTOM - (point.count / peak) * (BOTTOM - TOP),
  ]);
  const line = xy.map(([x, y], index) => `${index ? "L" : "M"}${String(x)} ${String(y)}`).join(" ");
  const end = xy.at(-1) ?? [VIEW_W, BOTTOM];

  return (
    <section aria-label="Open work" className={`${PANE} flex-wrap items-stretch gap-4.5`}>
      <div className="flex flex-[1_1_150px] flex-col gap-2">
        <span className={CAPTION}>Open tasks</span>
        <div className="flex items-baseline gap-2.5">
          <span data-testid="open-count" className={KPI}>
            {numbers.open}
          </span>
          <span className="font-mono text-control text-success">
            <span aria-hidden="true">↑ </span>
            {numbers.done} done
          </span>
        </div>
        <span className={CAPTION}>
          of <span className="font-mono text-fg-1">{numbers.total}</span> ·{" "}
          {numbers.percentComplete}% complete
        </span>
      </div>
      <div
        data-kpi-well
        className={`${WELL} h-(--kpi-well-height) flex-[1_1_220px] gap-1.5 px-3 pt-3 pb-2`}
      >
        {numbers.total === 0 || !first || !last || !middle ? (
          <p className="m-0 grid min-h-0 flex-1 place-items-center text-meta text-fg-3">
            No tasks yet.
          </p>
        ) : (
          <>
            <span className="text-meta text-fg-2">
              Tasks on the board, {day(first.date)}–{day(last.date)}
            </span>
            <svg
              viewBox={`0 0 ${String(VIEW_W)} ${String(VIEW_H)}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={`Tasks on the board grew from ${String(first.count)} on ${day(first.date)} to ${String(last.count)} on ${day(last.date)}`}
              className="h-(--spark-height) w-full overflow-visible"
            >
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="var(--accent)" stopOpacity="0.35" />
                  <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d="M0 22H240M0 52H240M0 82H240" stroke="var(--divider)" fill="none" />
              <path
                d={`${line} L${String(VIEW_W)} ${String(VIEW_H)} L0 ${String(VIEW_H)} Z`}
                fill={`url(#${gradientId})`}
              />
              <path
                d={line}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
              <circle cx={end[0]} cy={end[1]} r="3.5" fill="var(--accent)" />
            </svg>
            <div aria-hidden="true" className={`flex justify-between ${AXIS}`}>
              <span>{day(first.date)}</span>
              <span>{day(middle.date)}</span>
              <span>{day(last.date)}</span>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
