import { useLayoutEffect, useRef, useState } from "react";
import { AlertIcon, ClockIcon } from "../../../components/icons";
import { addDays, formatDay, type DueUrgency } from "../../../lib/dates";
import { priorityOf } from "../../board/components/statuses";
import type { Task } from "../../board/data/types";
import { DUE_WINDOW_DAYS, dueAhead, timelineLanes } from "../dueAhead";
import { AXIS, CAPTION, KPI, PANE, WELL } from "./styles";

interface DueAheadPaneProps {
  tasks: readonly Task[];
  today: string;
  onOpenTask: (id: string) => void;
}

const URGENCY_WORDS: Readonly<Record<DueUrgency, string>> = {
  overdue: "overdue",
  today: "due today",
  soon: "due soon",
  later: "",
};

/** The mark's outline by priority, as the legend shows; the name also says it in words. */
const ringOf = (priority: string) =>
  priority === "urgent"
    ? "var(--priority-urgent)"
    : priority === "high"
      ? "var(--text-1)"
      : "var(--text-faint)";

const LEGEND = [
  { name: "Urgent", color: "var(--priority-urgent)" },
  { name: "High", color: "var(--text-1)" },
  { name: "Other", color: "var(--text-faint)" },
];

/**
 * Where a day sits on the axis, in percent; overdue tasks sit at today, marked as overdue. A mark
 * shifts left by the same share of its own width, so it stays inside the well at both ends.
 */
const placeOf = (days: number) =>
  (Math.min(Math.max(days, 0), DUE_WINDOW_DAYS) / DUE_WINDOW_DAYS) * 100;

/** Due ahead: open tasks due within two weeks, how many this week, what is next, on a timeline. */
export function DueAheadPane({ tasks, today, onOpenTask }: DueAheadPaneProps) {
  const numbers = dueAhead(tasks, today);
  const year = Number(today.slice(0, 4));
  const day = (date: string) => formatDay(date, year);
  const next = numbers.next;

  // As many lanes as the well has room for, measured; until then (and where nothing is laid out)
  // every lane. The marks with no room are counted in the legend instead of being cut by its edge.
  const [maxLanes, setMaxLanes] = useState(Number.POSITIVE_INFINITY);
  const lanes = timelineLanes(numbers.items, maxLanes);
  const marks = numbers.items.flatMap((item, index) => {
    const lane = lanes[index];
    return lane === null || lane === undefined ? [] : [{ item, lane }];
  });
  const hidden = numbers.items.filter((_, index) => lanes[index] === null);
  const area = useRef<HTMLDivElement>(null);
  const hasMarks = numbers.items.length > 0;
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const measure = () => {
      // The lane-0 mark gives the mark's height and its inset from the axis; the token, the lane.
      const mark = element.querySelector<HTMLElement>('[data-lane="0"]');
      const lane = parseFloat(getComputedStyle(element).getPropertyValue("--timeline-lane"));
      const height = element.clientHeight;
      if (!mark || !height || !lane) return;
      const inset = height - mark.offsetTop - mark.offsetHeight;
      setMaxLanes(Math.max(1, Math.floor((height - inset - mark.offsetHeight) / lane) + 1));
    };
    measure();
    // Not every environment can observe size; the count is then right as of the first layout.
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    return () => {
      observer?.disconnect();
    };
  }, [hasMarks]);
  const ticks = [0, 5, 10, 15].map((offset) =>
    offset === 0 ? "Today" : day(addDays(today, offset)),
  );

  return (
    <section aria-label="Due ahead" className={`${PANE} flex-wrap items-stretch gap-4.5`}>
      <div className="flex flex-[1_1_170px] flex-col gap-2">
        <span className={CAPTION}>Due in the next two weeks</span>
        <div className="flex items-baseline gap-2.5">
          <span data-testid="due-count" className={KPI}>
            {numbers.count}
          </span>
          <span className="font-mono text-control text-warning">
            {numbers.thisWeek} by {day(numbers.weekEnd)}
          </span>
        </div>
        <span className={CAPTION}>
          Next:{" "}
          <span className="text-fg-1">
            {next
              ? `PB-${String(next.task.number)} · ${day(next.task.due_date ?? today)}`
              : "Nothing scheduled"}
          </span>
        </span>
      </div>
      <div
        data-kpi-well
        className={`${WELL} h-(--kpi-well-height) flex-[2_1_300px] gap-2 px-3.5 pt-3 pb-2.5`}
      >
        <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-meta text-fg-2">
          <span>
            {day(today)} → {day(numbers.horizon)}
          </span>
          {LEGEND.map((entry) => (
            <span key={entry.name} className="flex items-center gap-1.25">
              <span
                aria-hidden="true"
                className="h-0.5 w-2"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>
          ))}
          {hidden.length > 0 && (
            <span data-timeline-more className="ml-auto">
              and {hidden.length} more
              <span className="sr-only">
                :{" "}
                {hidden
                  .map((item) => `PB-${String(item.task.number)} ${item.task.title}`)
                  .join(", ")}
              </span>
            </span>
          )}
        </div>
        {marks.length === 0 ? (
          <p className="m-0 grid min-h-0 flex-1 place-items-center text-meta text-fg-3">
            Nothing due in the next two weeks.
          </p>
        ) : (
          // The well keeps one height: the lanes it has room for sit above the pinned axis, nearest
          // lane first.
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-(--timeline-axis) h-px bg-(--divider)"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-(--timeline-axis) left-0 w-px bg-accent shadow-(--drop-line-glow)"
            />
            <div ref={area} data-timeline-lanes className="relative min-h-0 flex-1">
              <ul aria-label="Due in the next two weeks" className="m-0 list-none p-0">
                {marks.map(({ item, lane }) => {
                  const { task, urgency } = item;
                  const due = day(task.due_date ?? today);
                  const words = [
                    `PB-${String(task.number)} ${task.title}`,
                    `due ${due}`,
                    URGENCY_WORDS[urgency],
                    `${priorityOf(task.priority).name} priority`,
                  ].filter(Boolean);
                  return (
                    <li key={task.id}>
                      <button
                        type="button"
                        data-lane={lane}
                        aria-label={words.join(", ")}
                        title={words.join(", ")}
                        onClick={() => {
                          onOpenTask(task.id);
                        }}
                        className="control absolute flex h-5 cursor-pointer [--touch-hit-y:var(--timeline-lane)] items-center gap-1 rounded-(--radius-control-sm) border-0 bg-(--control-fill) px-1.75 font-mono text-key font-(--weight-medium) whitespace-nowrap text-fg-1"
                        style={{
                          left: `${String(placeOf(item.days))}%`,
                          translate: `-${String(placeOf(item.days))}% 0`,
                          bottom: `calc(0.375rem + ${String(lane)} * var(--timeline-lane))`,
                          boxShadow: `inset 0 0 0 1px ${ringOf(task.priority)}`,
                        }}
                      >
                        {urgency === "overdue" && <AlertIcon className="text-danger" />}
                        {(urgency === "today" || urgency === "soon") && (
                          <ClockIcon className="text-warning" />
                        )}
                        PB-{task.number}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div
              data-timeline-axis
              aria-hidden="true"
              className={`flex h-(--timeline-axis) flex-none items-end justify-between ${AXIS}`}
            >
              {ticks.map((tick) => (
                <span key={tick}>{tick}</span>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
