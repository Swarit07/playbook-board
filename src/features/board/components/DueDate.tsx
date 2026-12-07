import { AlertIcon, ClockIcon } from "../../../components/icons";
import { dueUrgency, formatDueDate, todayLocal } from "../../../lib/dates";

const COLOR = {
  overdue: "text-(--due-overdue)",
  today: "text-(--due-today)",
  soon: "text-(--due-soon)",
  later: "text-(--due-later)",
} as const;

interface DueDateProps {
  /** "YYYY-MM-DD". */
  dueDate: string;
  /** Done tasks show the date quietly, with no urgency. */
  done: boolean;
  /** The viewer's local date; defaults to now. */
  today?: string;
}

/**
 * A due date with its urgency (design system section 3). Overdue, today and soon each carry an
 * icon and words, so none of them relies on color.
 */
export function DueDate({ dueDate, done, today = todayLocal() }: DueDateProps) {
  const urgency = dueUrgency(dueDate, today, done);
  const date = formatDueDate(dueDate, today);
  const color = done ? "text-(--due-done)" : COLOR[urgency];

  return (
    <span data-urgency={urgency} className={`flex items-center gap-1 font-mono ${color}`}>
      {urgency === "overdue" ? (
        <>
          <AlertIcon />
          <span className="font-sans">Overdue</span>
          <span className="sr-only">, due {date}</span>
        </>
      ) : (
        <>
          {(urgency === "today" || urgency === "soon") && <ClockIcon />}
          <span className="sr-only">{urgency === "soon" ? "Due soon, " : "Due "}</span>
          {date}
        </>
      )}
    </span>
  );
}
