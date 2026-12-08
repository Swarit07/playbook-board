import { useLayoutEffect, useRef } from "react";
import { AlertIcon, ClockIcon } from "../../../components/icons";
import { addDays, formatDay, type DueUrgency } from "../../../lib/dates";
import { priorityOf } from "../../board/components/statuses";
import type { Task } from "../../board/data/types";
import { DUE_WINDOW_DAYS, dueAhead, timelineLanes } from "../dueAhead";
import "./timelineFade.css";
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

  const lanes = timelineLanes(numbers.items);
  const marks = numbers.items.map((item, index) => ({ item, lane: lanes[index] ?? 0 }));
  const laneCount = Math.max(2, ...lanes.map((lane) => lane + 1));
  const scroller = useRef<HTMLDivElement>(null);
  // Which lane each mark is in: when it changes, show the lane next to the axis again. Not on
  // other renders, so a person who scrolled up stays where they are. No animation.
  const laneKey = marks.map(({ item, lane }) => `${item.task.id}:${String(lane)}`).join(",");
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [laneKey]);
  // An edge with more lanes past it fades out; nothing fades when every lane fits.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const mark = () => {
      const below = element.scrollHeight - element.clientHeight - element.scrollTop;
      element.toggleAttribute("data-more-above", element.scrollTop > 1);
      element.toggleAttribute("data-more-below", below > 1);
    };
    mark();
    element.addEventListener("scroll", mark, { passive: true });
    // Not every environment can observe size; the marks are then right as of the last scroll.
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(mark) : null;
    observer?.observe(element);
    if (element.firstElementChild) observer?.observe(element.firstElementChild);
    return () => {
      element.removeEventListener("scroll", mark);
      observer?.disconnect();
    };
  }, [laneKey]);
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
        </div>
        {marks.length === 0 ? (
          <p className="m-0 grid min-h-0 flex-1 place-items-center text-meta text-fg-3">
            Nothing due in the next two weeks.
          </p>
        ) : (
          // The well keeps one height: the lanes scroll above the pinned axis, nearest lane
          // first, every mark still reachable.
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-(--timeline-axis) h-px bg-(--divider)"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-(--timeline-axis) left-0 w-px bg-accent shadow-(--drop-line-glow)"
            />
            <div
              ref={scroller}
              data-timeline-scroll
              className="flex min-h-0 flex-1 flex-col overflow-y-auto"
            >
              <div
                className="relative mt-auto flex-none"
                style={{ height: `calc(${String(laneCount + 0.4)} * var(--timeline-lane))` }}
              >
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
