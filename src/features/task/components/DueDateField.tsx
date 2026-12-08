import { Popover } from "@base-ui/react/popover";
import { useRef, useState } from "react";
import { Calendar } from "../../../components/Calendar";
import { DueDate } from "../../board/components/DueDate";
import { dueUrgency, formatDueDate, todayLocal } from "../../../lib/dates";

interface DueDateFieldProps {
  dueDate: string | null;
  done: boolean;
  /** "YYYY-MM-DD", or null to clear. Only for a different value. */
  onChange: (date: string | null) => void;
}

/** What the trigger says to a screen reader, urgency in words. */
function describe(dueDate: string | null, today: string, done: boolean): string {
  if (!dueDate) return "none";
  const date = formatDueDate(dueDate, today);
  switch (dueUrgency(dueDate, today, done)) {
    case "overdue":
      return `Overdue, ${date}`;
    case "soon":
      return `due soon, ${date}`;
    default:
      return date;
  }
}

/** The due date as a button that opens a calendar popover, with Clear. */
export function DueDateField({ dueDate, done, onChange }: DueDateFieldProps) {
  const [open, setOpen] = useState(false);
  const popupRef = useRef<HTMLDivElement>(null);
  const today = todayLocal();

  function choose(date: string | null) {
    setOpen(false);
    if (date !== dueDate) onChange(date);
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={`Due date: ${describe(dueDate, today, done)}`}
        className="control flex h-(--control-height-sm) cursor-pointer items-center justify-self-start rounded-control border-0 bg-transparent px-2 text-control text-fg-1"
      >
        {dueDate ? (
          <DueDate dueDate={dueDate} done={done} today={today} />
        ) : (
          <span className="text-fg-3">Add a date</span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="start" className="z-50">
          <Popover.Popup
            ref={popupRef}
            aria-label="Choose a due date"
            initialFocus={() =>
              popupRef.current?.querySelector<HTMLElement>("[data-calendar-focus]") ?? true
            }
            className="surface-float flex flex-col gap-2 rounded-card p-3 outline-none origin-(--transform-origin) transition-[opacity,scale] duration-(--duration-popover) ease-out data-ending-style:scale-(--scale-popover) data-ending-style:opacity-0 data-starting-style:scale-(--scale-popover) data-starting-style:opacity-0"
          >
            <Calendar value={dueDate} today={today} onSelect={choose} />
            {dueDate && (
              <button
                type="button"
                aria-label="Clear date"
                onClick={() => {
                  choose(null);
                }}
                className="control h-(--control-height-sm) cursor-pointer self-start rounded-control border-0 bg-transparent px-2 text-control text-fg-2"
              >
                Clear
              </button>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
