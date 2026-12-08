import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  addDays,
  addMonths,
  dayOfWeek,
  formatLongDate,
  formatMonth,
  monthDays,
} from "../lib/dates";
import { ChevronLeftIcon, ChevronRightIcon } from "./icons";
import { IconButton } from "./IconButton";

const WEEKDAYS = [
  ["Su", "Sunday"],
  ["Mo", "Monday"],
  ["Tu", "Tuesday"],
  ["We", "Wednesday"],
  ["Th", "Thursday"],
  ["Fr", "Friday"],
  ["Sa", "Saturday"],
] as const;

/** Keys that move the focused day, and how far. */
const MOVES: Partial<Record<string, (date: string) => string>> = {
  ArrowLeft: (date) => addDays(date, -1),
  ArrowRight: (date) => addDays(date, 1),
  ArrowUp: (date) => addDays(date, -7),
  ArrowDown: (date) => addDays(date, 7),
  Home: (date) => addDays(date, -dayOfWeek(date)),
  End: (date) => addDays(date, 6 - dayOfWeek(date)),
  PageUp: (date) => addMonths(date, -1),
  PageDown: (date) => addMonths(date, 1),
};

interface CalendarProps {
  /** The chosen date, "YYYY-MM-DD", or null. */
  value: string | null;
  /** The viewer's local date, marked in the grid. */
  today: string;
  onSelect: (date: string) => void;
}

/**
 * A month grid (design system section 8, date picker). Arrow keys move by day and week, Home and
 * End to the week's ends, Page Up and Page Down by month. Dates stay calendar days throughout.
 * One day button is tabbable at a time; `data-calendar-focus` marks it for the popup to focus.
 */
export function Calendar({ value, today, onSelect }: CalendarProps) {
  const [focused, setFocused] = useState(value ?? today);
  const moveFocusRef = useRef(false);
  const gridRef = useRef<HTMLTableElement>(null);
  const labelId = useId();

  useEffect(() => {
    if (!moveFocusRef.current) return;
    moveFocusRef.current = false;
    gridRef.current?.querySelector<HTMLElement>(`[data-date="${focused}"]`)?.focus();
  }, [focused]);

  const days = monthDays(focused);
  const first = days[0] ?? focused;
  const cells: (string | null)[] = [...Array<null>(dayOfWeek(first)).fill(null), ...days];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, row) =>
    cells.slice(row * 7, row * 7 + 7),
  );

  function onKeyDown(event: KeyboardEvent) {
    const move = MOVES[event.key];
    if (!move) return;
    event.preventDefault();
    moveFocusRef.current = true;
    setFocused(move(focused));
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        <IconButton
          label="Previous month"
          className="size-7 bg-transparent text-fg-2"
          onClick={() => {
            setFocused(addMonths(focused, -1));
          }}
        >
          <ChevronLeftIcon />
        </IconButton>
        <p id={labelId} className="m-0 flex-1 text-center text-control font-(--weight-semibold)">
          {formatMonth(focused)}
        </p>
        <IconButton
          label="Next month"
          className="size-7 bg-transparent text-fg-2"
          onClick={() => {
            setFocused(addMonths(focused, 1));
          }}
        >
          <ChevronRightIcon />
        </IconButton>
      </div>

      <table
        ref={gridRef}
        role="grid"
        aria-labelledby={labelId}
        onKeyDown={onKeyDown}
        className="border-collapse text-control"
      >
        <thead>
          <tr>
            {WEEKDAYS.map(([short, long]) => (
              <th
                key={long}
                scope="col"
                abbr={long}
                className="size-8 p-0 text-center text-meta font-(--weight-regular) text-fg-3"
              >
                {short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week.find(Boolean) ?? "empty"}>
              {week.map((date, column) =>
                date ? (
                  <td
                    key={date}
                    role="gridcell"
                    aria-selected={date === value}
                    className="p-0 text-center"
                  >
                    <button
                      type="button"
                      data-date={date}
                      data-calendar-focus={date === focused ? "" : undefined}
                      tabIndex={date === focused ? 0 : -1}
                      aria-label={formatLongDate(date)}
                      aria-current={date === today ? "date" : undefined}
                      onClick={() => {
                        onSelect(date);
                      }}
                      className={[
                        "control size-8 cursor-pointer rounded-control [--touch-hit-x:100%] [--touch-hit-y:100%] border-0 p-0 font-mono text-meta",
                        date === value
                          ? "bg-accent font-(--weight-semibold) text-accent-ink hover:bg-accent hover:text-accent-ink"
                          : "bg-transparent text-fg-1",
                        date === today && date !== value ? "shadow-(--today-ring) text-accent" : "",
                      ].join(" ")}
                    >
                      {Number(date.slice(8))}
                    </button>
                  </td>
                ) : (
                  // Blank days before the 1st and after the month's last day.
                  <td key={`blank-${String(column)}`} aria-hidden="true" />
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
