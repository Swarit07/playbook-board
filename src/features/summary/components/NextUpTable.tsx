import { useId } from "react";
import { AlertIcon, ClockIcon } from "../../../components/icons";
import { dueUrgency, formatDueDate } from "../../../lib/dates";
import { StatusSquare } from "../../board/components/StatusSquare";
import { priorityOf, STATUSES } from "../../board/components/statuses";
import type { Task } from "../../board/data/types";
import { nextUp } from "../nextUp";
import { PANE } from "./styles";

interface NextUpTableProps {
  tasks: readonly Task[];
  today: string;
  onOpenTask: (id: string) => void;
}

const URGENCY_TEXT = { overdue: "Overdue", today: "Due today", soon: "Due soon" } as const;

/** Next up: the open tasks to do first, as a table; a row opens its task. */
export function NextUpTable({ tasks, today, onOpenTask }: NextUpTableProps) {
  const headingId = useId();
  const { rows, more } = nextUp(tasks);
  const cell = "border-b border-(--divider) px-2 py-0";

  return (
    <section aria-labelledby={headingId} className={`${PANE} flex-col gap-2.5 pt-5 pb-3.5`}>
      <h2 id={headingId} className="m-0 text-(length:--text-pane-title) font-(--weight-semibold)">
        Next up
      </h2>
      {rows.length === 0 ? (
        <p className="m-0 py-3 text-meta text-fg-3">
          {tasks.length === 0 ? "No tasks yet." : "Nothing open. Every task is done."}
        </p>
      ) : (
        <table aria-labelledby={headingId} className="w-full table-fixed border-collapse text-left">
          <thead>
            <tr className="text-meta text-fg-3">
              <th scope="col" className={`${cell} py-1.5 font-(--weight-regular)`}>
                Task
              </th>
              <th scope="col" className={`${cell} w-20 py-1.5 font-(--weight-regular)`}>
                Due
              </th>
              <th
                scope="col"
                className={`${cell} w-17.5 py-1.5 text-right font-(--weight-regular)`}
              >
                Priority
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((task) => {
              const status = STATUSES.find((info) => info.id === task.status);
              const urgency = task.due_date ? dueUrgency(task.due_date, today, false) : "later";
              const priority = priorityOf(task.priority);
              return (
                <tr
                  key={task.id}
                  className="relative h-11 text-(length:--text-control) hover:bg-(--control-hover)"
                >
                  <td className={cell}>
                    <span className="flex min-w-0 items-center gap-2">
                      {status && <StatusSquare color={status.color} />}
                      <button
                        type="button"
                        title={task.title}
                        onClick={() => {
                          onOpenTask(task.id);
                        }}
                        className="min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left font-[inherit] text-fg-1 after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline-(length:--focus-ring-width) focus-visible:after:-outline-offset-(length:--focus-ring-width) focus-visible:after:outline-(--focus-ring-color) focus-visible:after:outline-solid"
                      >
                        {task.title}
                      </button>
                      {status && <span className="sr-only">, {status.name}</span>}
                    </span>
                  </td>
                  <td className={`${cell} font-mono text-meta`}>
                    {task.due_date ? (
                      <span
                        className={`flex items-center gap-1 whitespace-nowrap ${urgency === "overdue" ? "text-danger" : urgency === "later" ? "text-fg-2" : "text-warning"}`}
                      >
                        {urgency === "overdue" && <AlertIcon />}
                        {(urgency === "today" || urgency === "soon") && <ClockIcon />}
                        {formatDueDate(task.due_date, today)}
                        {urgency !== "later" && (
                          <span className="sr-only">, {URGENCY_TEXT[urgency]}</span>
                        )}
                      </span>
                    ) : (
                      <span className="text-fg-3">
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">No due date</span>
                      </span>
                    )}
                  </td>
                  <td
                    className={`${cell} text-right font-mono text-meta ${priority.urgent ? "text-(--priority-urgent)" : task.priority === "high" ? "text-fg-1" : "text-fg-2"}`}
                  >
                    {priority.name}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {more > 0 && <p className="m-0 px-2 text-meta text-fg-3">and {more} more</p>}
    </section>
  );
}
