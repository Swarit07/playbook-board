import type { ReactNode } from "react";
import { AlertIcon, CheckIcon, ClockIcon, OfflineIcon } from "../../../components/icons";
import { SWATCH_CLASS } from "../../../components/swatches";
import { Timestamp } from "../../../components/Timestamp";
import { useNow } from "../../../components/useNow";
import { toLabelColor } from "../../../lib/colors";
import { formatDueDate } from "../../../lib/dates";
import { StatusSquare } from "../../board/components/StatusSquare";
import { STATUSES } from "../../board/components/statuses";
import type { Task } from "../../board/data/types";
import type { Label } from "../../labels/types";
import { workByLabel } from "../../summary/workByLabel";
import { completion, dueNext, flow, priorityMix, type PriorityKey } from "../insightsData";

const tasksWord = (count: number) => `${String(count)} ${count === 1 ? "task" : "tasks"}`;

/** Said where a widget has nothing to show. */
function Empty({ children }: { children: string }) {
  return <p className="m-0 text-control text-fg-3">{children}</p>;
}

const STATUS_COLOR = new Map(STATUSES.map((status) => [status.id, status.color]));
const STATUS_NAME = new Map<string, string>(STATUSES.map((status) => [status.id, status.name]));

/** Flow: a bar per column, scaled to the busiest. The list carries the numbers as text. */
export function FlowWidget({ tasks }: { tasks: readonly Task[] }) {
  const { columns, max } = flow(tasks);
  return (
    <div className="flex min-h-(--insights-flow-min-height) flex-1 flex-col justify-end rounded-(--radius-well-lg) bg-well px-3 pt-4.5 pb-3.5 shadow-(--well-ring) md:px-4.5">
      {max === 0 && <Empty>No tasks yet. Each column’s count shows here.</Empty>}
      <ul
        aria-label="Tasks per column"
        className="m-0 grid flex-1 list-none grid-cols-4 items-end gap-2 p-0 md:gap-4.5"
      >
        {columns.map((column) => (
          <li key={column.status} className="flex h-full flex-col justify-end gap-2.5">
            <span className="sr-only">{`${column.name}: ${tasksWord(column.count)}`}</span>
            <span
              aria-hidden="true"
              className="font-mono text-(length:--text-tile-count) leading-none font-(--weight-medium) tracking-(--tracking-kpi) text-fg-1"
            >
              {column.count}
            </span>
            <span
              aria-hidden="true"
              className="insights-grow-y block min-h-(--insights-flow-bar-min) rounded-t-(--radius-field) rounded-b-(--label-radius)"
              style={{
                height: `calc(var(--insights-flow-bar-max) * ${String(max ? column.count / max : 0)})`,
                backgroundColor: STATUS_COLOR.get(column.status),
              }}
            />
            <span aria-hidden="true" className="text-meta leading-tight text-fg-2">
              {column.name}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Completion: the share of the whole board that is Done, and what is still open. */
export function CompletionWidget({ tasks, today }: { tasks: readonly Task[]; today: string }) {
  const numbers = completion(tasks, today);
  return (
    <div className="flex flex-col gap-3.5">
      <p className="m-0 flex items-baseline gap-2.5">
        <span
          data-testid="completion-percent"
          className="font-mono text-(length:--text-kpi-insights) leading-none font-(--weight-medium) tracking-(--tracking-kpi-insights) text-fg-1"
        >
          {numbers.percent}%
        </span>
        <span className="text-control text-fg-3">
          {numbers.total === 0
            ? "No tasks yet"
            : `${String(numbers.done)} of ${String(numbers.total)} done`}
        </span>
      </p>
      <div
        aria-hidden="true"
        className="h-(--insights-meter-height) overflow-hidden rounded-full bg-(--control-fill)"
      >
        <div
          className="insights-grow-x h-full rounded-full bg-success"
          style={{ width: `${String(numbers.percent)}%` }}
        />
      </div>
      <p className="m-0 text-(length:--text-meta-lg) text-fg-3">
        {numbers.open} open · {numbers.hot} marked high or urgent
      </p>
    </div>
  );
}

interface ByLabelProps {
  tasks: readonly Task[];
  labels: readonly Label[];
  taskLabels: ReadonlyMap<string, readonly string[]>;
}

/** By label: tasks per label over the whole board, busiest first, unlabeled last. */
export function ByLabelWidget({ tasks, labels, taskLabels }: ByLabelProps) {
  const { tiles } = workByLabel(tasks, labels, taskLabels);
  if (tiles.length === 0) return <Empty>No tasks yet.</Empty>;
  const max = Math.max(...tiles.map((tile) => tile.count));
  return (
    <ul aria-label="Tasks per label" className="m-0 flex list-none flex-col gap-3 p-0">
      {tiles.map((tile) => (
        <li
          key={tile.labelId ?? "unlabeled"}
          className="grid grid-cols-[var(--insights-label-name-width)_1fr_auto] items-center gap-3 text-(length:--text-meta-lg)"
        >
          <span className="sr-only">{`${tile.name}: ${tasksWord(tile.count)}`}</span>
          <span aria-hidden="true" className="flex min-w-0 items-center gap-1.75 text-fg-1">
            <span
              className={`size-1.5 flex-none rounded-full ${
                tile.labelId ? SWATCH_CLASS[toLabelColor(tile.color)] : "bg-fg-faint"
              }`}
            />
            <span className="truncate">{tile.name}</span>
          </span>
          <span
            aria-hidden="true"
            className="h-(--insights-label-bar-height) rounded-full bg-(--control-fill)"
          >
            <span
              className="insights-grow-x block h-full rounded-full bg-(image:--insights-label-bar)"
              style={{ width: `${String((tile.count / max) * 100)}%` }}
            />
          </span>
          <span aria-hidden="true" className="text-right font-mono text-fg-2">
            {tile.count}
          </span>
        </li>
      ))}
    </ul>
  );
}

const URGENCY_WORDS = { overdue: "overdue", today: "due today", soon: "due soon", later: "" };

interface DueNextProps {
  tasks: readonly Task[];
  today: string;
  onOpenTask: (id: string) => void;
}

/** Due next: open tasks with a date, earliest first; each row opens its task. */
export function DueNextWidget({ tasks, today, onOpenTask }: DueNextProps) {
  const { rows, more } = dueNext(tasks, today);
  if (rows.length === 0) return <Empty>No open tasks have a due date.</Empty>;
  return (
    <div className="flex flex-col gap-2">
      <ul aria-label="Open tasks by due date" className="m-0 flex list-none flex-col p-0">
        {rows.map(({ task, urgency }) => {
          const due = formatDueDate(task.due_date ?? today, today);
          const column = STATUS_NAME.get(task.status) ?? "";
          // The row's own words first, in the order shown, so speech input can say them.
          const name = [
            due,
            task.title,
            column,
            URGENCY_WORDS[urgency],
            `PB-${String(task.number)}`,
          ]
            .filter(Boolean)
            .join(", ");
          return (
            <li key={task.id} className="border-t border-(--divider)">
              <button
                type="button"
                aria-label={name}
                onClick={() => {
                  onOpenTask(task.id);
                }}
                className="control flex w-full cursor-pointer items-center gap-3 rounded-control border-0 bg-transparent px-0 py-2.5 text-left text-control text-fg-1"
              >
                <span className="flex min-w-(--insights-date-width) flex-none items-center gap-1 font-mono text-meta whitespace-nowrap">
                  {urgency === "overdue" && <AlertIcon className="flex-none text-danger" />}
                  {(urgency === "today" || urgency === "soon") && (
                    <ClockIcon className="flex-none text-warning" />
                  )}
                  {due}
                </span>{" "}
                <span className="min-w-0 flex-1 truncate">{task.title}</span>{" "}
                <span className="flex-none rounded-full bg-(--control-fill) px-2 py-0.5 text-meta text-fg-2">
                  {column}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {more > 0 && <p className="m-0 text-meta text-fg-3">and {more} more</p>}
    </div>
  );
}

const MIX_COLOR: Readonly<Record<PriorityKey, string>> = {
  urgent: "var(--priority-urgent)",
  high: "var(--text-1)",
  normal: "var(--text-3)",
  low: "var(--priority-bar-off)",
};

/** Priority mix: open tasks by priority as one stacked bar, with a named legend. */
export function PriorityMixWidget({ tasks }: { tasks: readonly Task[] }) {
  const { open, slices } = priorityMix(tasks);
  if (open === 0) return <Empty>No open tasks.</Empty>;
  return (
    <div className="flex flex-col gap-4">
      <div aria-hidden="true" className="flex h-(--insights-mix-height) gap-0.75">
        {slices
          .filter((slice) => slice.count > 0)
          .map((slice) => (
            <span
              key={slice.priority}
              className="insights-grow-x rounded-(--label-radius)"
              style={{
                width: `${String((slice.count / open) * 100)}%`,
                backgroundColor: MIX_COLOR[slice.priority],
              }}
            />
          ))}
      </div>
      <ul
        aria-label="Open tasks by priority"
        className="m-0 grid list-none grid-cols-2 gap-2.5 p-0"
      >
        {slices.map((slice) => (
          <li
            key={slice.priority}
            className="flex items-center gap-2 text-(length:--text-meta-lg) text-fg-2"
          >
            <StatusSquare color={MIX_COLOR[slice.priority]} />
            <span className="sr-only">{`${slice.name}: ${tasksWord(slice.count)}`}</span>
            <span aria-hidden="true">{slice.name}</span>
            <span aria-hidden="true" className="ml-auto font-mono text-fg-1">
              {slice.count}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface SessionInfo {
  /** Whether this browser holds a guest session right now. */
  active: boolean;
  /** When the session began, if the browser knows. */
  startedAt: string | null;
  isOnline: boolean;
  /** Edits made here that the database has not confirmed yet. */
  hasUnsavedChanges: boolean;
}

/** A Session row: a mark, a sentence, and a short note. The sentence says it all in words. */
function SessionRow({ mark, text, note }: { mark: ReactNode; text: string; note?: ReactNode }) {
  return (
    <li className="flex items-center gap-2.5">
      <span aria-hidden="true" className="grid size-4 flex-none place-items-center">
        {mark}
      </span>
      <span className="min-w-0 flex-1">{text}</span>
      {note !== undefined && <span className="font-mono text-meta text-fg-3">{note}</span>}
    </li>
  );
}

const FACT_MARK = <StatusSquare color="var(--text-3)" />;

/** The saving row: what is actually so right now. */
function savingRow({ isOnline, hasUnsavedChanges }: SessionInfo) {
  if (!isOnline)
    return {
      mark: <OfflineIcon className="text-warning" />,
      text: "Offline: changes will be sent when the connection returns",
      note: "offline",
    };
  if (hasUnsavedChanges)
    return {
      mark: <ClockIcon className="text-warning" />,
      text: "Saving your latest changes",
      note: "saving",
    };
  return {
    mark: <CheckIcon className="text-success" />,
    text: "Changes are saved as you make them",
    note: "live",
  };
}

/**
 * Session: this guest's board as the browser knows it. Each line is true when shown: the
 * session and saving lines come from props, and the privacy line states how the app is built,
 * not a check this page runs. Never the user id, a token or an email.
 */
export function SessionWidget({ session, taskCount }: { session: SessionInfo; taskCount: number }) {
  const now = useNow();
  const saving = savingRow(session);
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0 text-control text-fg-1">
      {session.active ? (
        <SessionRow
          mark={<CheckIcon className="text-success" />}
          text="Guest session active"
          note={session.startedAt ? <Timestamp iso={session.startedAt} now={now} /> : "guest"}
        />
      ) : (
        <SessionRow mark={FACT_MARK} text="No guest session in this browser" />
      )}
      <SessionRow mark={FACT_MARK} text="Your board is private to this browser session" />
      {session.active && <SessionRow {...saving} />}
      <SessionRow mark={FACT_MARK} text="Tasks on this board" note={taskCount} />
    </ul>
  );
}
