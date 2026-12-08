import { useId, useRef, type HTMLAttributes, type Ref } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "../../../components/icons";
import { AvatarStack } from "../../../components/AvatarStack";
import { IconButton } from "../../../components/IconButton";
import { SWATCH_CLASS, TAG_SHAPE } from "../../../components/swatches";
import { splitOverflow } from "../../../lib/people";
import { LabelTag } from "../../labels/components/LabelTag";
import type { Label } from "../../labels/types";
import type { Member } from "../../team/types";
import { useCardExtras } from "../boardPeople";
import { DueDate } from "./DueDate";
import { PriorityMeter } from "./PriorityMeter";
import type { StatusInfo, Task } from "./statuses";
import { TaskKey } from "./TaskKey";
import { landedFromElsewhere } from "../../../components/clicks";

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
  /** The task's labels, in the order to show them. By default, the board's (CardExtrasContext). */
  labels?: readonly Label[];
  /** The task's assignees, in the order to show them. By default, the board's. */
  assignees?: readonly Member[];
  /** Subtasks done and in all; null or a total of zero shows nothing. */
  subtaskCount?: { done: number; total: number } | null;
}

export interface CardDrag {
  /** Pointer and touch listeners for the whole card. */
  listeners: HTMLAttributes<HTMLElement> | undefined;
  /** The keyboard handle is the title button: Space lifts. */
  handleRef: Ref<HTMLButtonElement>;
  /** Id of the board's one set of drag instructions. */
  describedBy: string | undefined;
}

/** Label tags shown on a card before "+N". */
const CARD_LABELS = 2;

/**
 * A task card (design system section 8): up to two label tags then "+N" and the key; the title;
 * priority, due date, subtask count and assignee avatars.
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
  labels: labelsGiven,
  assignees: assigneesGiven,
  subtaskCount: subtaskCountGiven,
}: TaskCardProps) {
  const fromBoard = useCardExtras(task.id);
  /** The click count of the last click the title had, to tell a repeat from a stray. */
  const lastClick = useRef(0);
  const subtaskCount = subtaskCountGiven === undefined ? fromBoard.subtaskCount : subtaskCountGiven;
  const labels = labelsGiven ?? fromBoard.labels;
  const assignees = assigneesGiven ?? fromBoard.assignees;
  const overlay = appearance === "overlay";
  const resting = appearance === "resting";
  const titleId = useId();
  const tags = splitOverflow(labels, CARD_LABELS);
  // The arrows (24 px, 44 px on touch) overhang the 18 px top row so the card keeps its height.
  // On touch only the hit area grows; the visible shape stays 24 px.
  const arrowClass =
    "pressable relative z-10 -my-0.75 bg-transparent text-fg-2 pointer-coarse:-my-3.25";
  const arrowShape =
    "grid size-(--target-min) place-items-center rounded-control bg-(--control-fill)";

  return (
    <article
      aria-labelledby={titleId}
      data-task-id={overlay ? undefined : task.id}
      data-edge-light={overlay ? undefined : ""}
      data-drag-source={appearance === "source" ? "" : undefined}
      inert={overlay}
      {...drag?.listeners}
      className={[
        "group relative flex touch-manipulation flex-col gap-2.25 rounded-card bg-card px-(--card-padding-x) py-(--card-padding-y) shadow-(--shadow-card) transition-colors duration-(--duration-press) hover:bg-card-hover",
        appearance === "source" ? "opacity-(--drag-source-opacity)" : "",
        overlay ? "cursor-grabbing bg-card-hover" : "",
      ].join(" ")}
    >
      <div data-slot="top" className="flex min-h-(--label-height) min-w-0 items-center gap-1.5">
        {tags.shown.length > 0 && (
          <ul aria-label="Labels" className="m-0 flex min-w-0 list-none items-center gap-1 p-0">
            {tags.shown.map((label) => (
              <li key={label.id} className="flex min-w-0">
                <LabelTag label={label} />
              </li>
            ))}
            {tags.hidden.length > 0 && (
              <li className="flex">
                <span aria-hidden="true" className={`${TAG_SHAPE} ${SWATCH_CLASS.gray}`}>
                  +{tags.hidden.length}
                </span>
                <span className="sr-only">
                  and {tags.hidden.length} more: {tags.hidden.map((label) => label.name).join(", ")}
                </span>
              </li>
            )}
          </ul>
        )}
        <span className="flex-none">
          <TaskKey number={task.number} />
        </span>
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
          onClick={(event) => {
            if (!landedFromElsewhere(event, lastClick)) onOpen();
          }}
          className={[
            // The whole card is the target (its ::after); the button's own box is padded to the 24 px
            // minimum too, with equal negative margins so the card's layout doesn't move.
            "-my-0.75 cursor-pointer border-0 bg-transparent px-0 py-0.75 text-left font-[inherit] [overflow-wrap:anywhere]",
            "after:absolute after:inset-0 after:rounded-card after:content-['']",
            "focus-visible:outline-none focus-visible:after:outline-(length:--focus-ring-width) focus-visible:after:outline-offset-(length:--focus-ring-offset) focus-visible:after:outline-(--focus-ring-color) focus-visible:after:outline-solid",
            done ? "text-fg-2" : "text-fg-1",
          ].join(" ")}
        >
          {task.title}
        </button>
      </h3>

      <div data-slot="meta" className="flex items-center gap-2 text-meta text-fg-2">
        <PriorityMeter priority={task.priority} />
        {task.due_date && <DueDate dueDate={task.due_date} done={done} />}
        {subtaskCount && subtaskCount.total > 0 && (
          <span className="ml-auto font-mono">
            <span aria-hidden="true">
              {subtaskCount.done}/{subtaskCount.total}
            </span>
            <span className="sr-only">
              {subtaskCount.done} of {subtaskCount.total} subtasks done
            </span>
          </span>
        )}
        {assignees.length > 0 && (
          // No height of its own, so the 20 px avatars never make the row taller.
          <span className="ml-auto flex h-0 items-center">
            <AvatarStack members={assignees} />
          </span>
        )}
      </div>
    </article>
  );
}
