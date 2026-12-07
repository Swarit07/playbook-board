import {
  defaultAnimateLayoutChanges,
  useSortable,
  type AnimateLayoutChanges,
} from "@dnd-kit/sortable";
import type { CSSProperties } from "react";
import type { DropMotion } from "./dragTokens";
import type { StatusInfo, Task } from "./statuses";
import { TaskCard, type MoveDirection } from "./TaskCard";

interface SortableTaskCardProps {
  task: Task;
  previous: StatusInfo | null;
  next: StatusInfo | null;
  done: boolean;
  motion: DropMotion;
  onMove: (direction: MoveDirection) => void;
  onOpen: () => void;
}

/** Cards that change column mid-drag animate into place instead of jumping. */
const animateLayoutChanges: AnimateLayoutChanges = (args) =>
  defaultAnimateLayoutChanges({ ...args, wasDragging: true });

/** A card in a column's sortable list. While it is dragged it stays as the 40% source with the drop line above it. */
export function SortableTaskCard({ task, motion, ...card }: SortableTaskCardProps) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    listeners,
    attributes,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
    animateLayoutChanges,
    transition: motion.duration > 0 ? { duration: motion.duration, easing: motion.easing } : null,
  });

  const style: CSSProperties = {
    transform: transform
      ? `translate3d(${String(Math.round(transform.x))}px, ${String(Math.round(transform.y))}px, 0)`
      : undefined,
    transition,
  };

  return (
    <li ref={setNodeRef} style={style} className="relative">
      {isDragging && (
        <div
          aria-hidden="true"
          data-drop-line
          className="absolute inset-x-1.5 -top-[calc((var(--card-gap)+var(--drop-line))/2)] h-(--drop-line) rounded-full bg-accent shadow-(--drop-line-glow)"
        />
      )}
      <TaskCard
        task={task}
        {...card}
        appearance={isDragging ? "source" : "resting"}
        drag={{
          listeners,
          handleRef: setActivatorNodeRef,
          // Points at the board's one hidden set of drag instructions.
          describedBy: attributes["aria-describedby"],
        }}
      />
    </li>
  );
}
