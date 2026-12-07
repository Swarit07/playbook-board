import { useId, type HTMLAttributes, type Ref } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "../../../components/icons";
import { IconButton } from "../../../components/IconButton";
import { DueDate } from "./DueDate";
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
  /** Drag wiring from the sortable wrapper; absent on the lifted copy. */
  drag?: CardDrag;
  /**
   * "source": the card left behind while it is dragged, at 40%.
   * "overlay": the lifted copy under the pointer, not interactive.
   */
  appearance?: "resting" | "source" | "overlay";
}

export interface CardDrag {
  /** Pointer and touch listeners for the whole card. */
  listeners: HTMLAttributes<HTMLElement> | undefined;
  /** The keyboard handle is the title button: Space lifts. */
  handleRef: Ref<HTMLButtonElement>;
  /** Id of the board's one set of drag instructions. */
  describedBy: string | undefined;
}

/**
 * A task card (design system section 8) with the fields that exist so far: key, title,
 * priority and due date. Label tags go before the key in the top row; subtask count and
 * avatars follow the due date in the bottom row.
 */
export function TaskCard({
  task,
  previous,
  next,
  done,
  onMove,
  onOpen,
  drag,
  appearance = "resting",
}: TaskCardProps) {
  const overlay = appearance === "overlay";
  const resting = appearance === "resting";
  const titleId = useId();
  // The arrows (24 px, 44 px on touch) overhang the 18 px top row so the card keeps its height.
  // On touch only the hit area grows; the visible shape stays 24 px.
  const arrowClass = "relative z-10 -my-0.75 bg-transparent text-fg-2 pointer-coarse:-my-3.25";
  const arrowShape =
    "grid size-(--target-min) place-items-center rounded-control bg-(--control-fill)";

  return (
    <article
      aria-labelledby={titleId}
      data-task-id={overlay ? undefined : task.id}
      inert={overlay}
      {...drag?.listeners}
      className={[
        "group relative flex touch-manipulation flex-col gap-2.25 rounded-card bg-card px-(--card-padding-x) py-(--card-padding-y) shadow-(--shadow-card) transition-colors duration-(--duration-press) hover:bg-card-hover",
        appearance === "source" ? "opacity-(--drag-source-opacity)" : "",
        overlay ? "cursor-grabbing bg-card-hover" : "",
      ].join(" ")}
    >
      <div className="flex min-h-(--label-height) items-center gap-1.5">
        <TaskKey number={task.number} />
        <div
          hidden={!resting}
          className="ml-auto flex gap-0.5 opacity-0 transition-opacity duration-(--duration-press) group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        >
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
          ref={drag?.handleRef}
          aria-describedby={drag?.describedBy}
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
        {task.due_date && <DueDate dueDate={task.due_date} done={done} />}
      </div>
    </article>
  );
}
