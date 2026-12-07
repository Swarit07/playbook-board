import { useId } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "../../../components/icons";
import { IconButton } from "../../../components/IconButton";
import { PriorityMeter } from "./PriorityMeter";
import type { StatusInfo, Task } from "./statuses";
import { TaskKey } from "./TaskKey";

export type MoveDirection = "previous" | "next";

interface TaskCardProps {
  task: Task;
  /** The neighboring columns, or null at the board's edge. */
  previous: StatusInfo | null;
  next: StatusInfo | null;
  /** Done cards read quieter. */
  done: boolean;
  onMove: (direction: MoveDirection) => void;
  onOpen: () => void;
}

/**
 * A task card (design system section 8) with the fields that exist so far: key, title, priority.
 * Label tags go before the key in the top row; due date, subtask count and avatars follow the
 * priority in the bottom row.
 */
export function TaskCard({ task, previous, next, done, onMove, onOpen }: TaskCardProps) {
  const titleId = useId();
  // The arrows (24 px, 44 px on touch) overhang the 18 px top row so the card keeps its height.
  // On touch only the hit area grows; the visible shape stays 24 px.
  const arrowClass = "relative z-10 -my-0.75 bg-transparent text-fg-2 pointer-coarse:-my-3.25";
  const arrowShape =
    "grid size-(--target-min) place-items-center rounded-control bg-(--control-fill)";

  return (
    <article
      aria-labelledby={titleId}
      data-task-id={task.id}
      className="group relative flex flex-col gap-2.25 rounded-card bg-card px-(--card-padding-x) py-(--card-padding-y) shadow-(--shadow-card) transition-colors duration-(--duration-press) hover:bg-card-hover"
    >
      <div className="flex min-h-(--label-height) items-center gap-1.5">
        <TaskKey number={task.number} />
        <div className="ml-auto flex gap-0.5 opacity-0 transition-opacity duration-(--duration-press) group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
          {previous && (
            <IconButton
              label={`Move ${task.title} left to ${previous.name}`}
              data-move="previous"
              className={arrowClass}
              onClick={() => {
                onMove("previous");
              }}
            >
              <span className={arrowShape}>
                <ChevronLeftIcon />
              </span>
            </IconButton>
          )}
          {next && (
            <IconButton
              label={`Move ${task.title} right to ${next.name}`}
              data-move="next"
              className={arrowClass}
              onClick={() => {
                onMove("next");
              }}
            >
              <span className={arrowShape}>
                <ChevronRightIcon />
              </span>
            </IconButton>
          )}
        </div>
      </div>

      <h3 className="m-0 text-(length:--text-card-title) leading-(--leading-card-title) font-(--weight-medium)">
        <button
          type="button"
          id={titleId}
          data-open
          onClick={onOpen}
          className={[
            "cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit] [overflow-wrap:anywhere]",
            "after:absolute after:inset-0 after:rounded-card after:content-['']",
            "focus-visible:outline-none focus-visible:after:outline-(length:--focus-ring-width) focus-visible:after:outline-offset-(length:--focus-ring-offset) focus-visible:after:outline-(--focus-ring-color) focus-visible:after:outline-solid",
            done ? "text-fg-2" : "text-fg-1",
          ].join(" ")}
        >
          {task.title}
        </button>
      </h3>

      <div className="flex items-center gap-2 text-meta text-fg-2">
        <PriorityMeter priority={task.priority} />
      </div>
    </article>
  );
}
