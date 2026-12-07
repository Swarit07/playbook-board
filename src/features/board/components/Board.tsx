import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { BoardSkeleton } from "./BoardSkeleton";
import { Column } from "./Column";
import { positionBetween } from "./positionStub";
import { groupByStatus, STATUSES, type Task, type TaskStatus } from "./statuses";
import type { MoveDirection } from "./TaskCard";

export type { Task, TaskStatus } from "./statuses";

interface BoardProps {
  /** Any order: the board groups by status and sorts by position. */
  tasks: Task[];
  /** Shows the skeleton instead of the columns. */
  isPending: boolean;
  onCreate: (status: TaskStatus) => void;
  onMove: (id: string, status: TaskStatus, position: number) => void;
  onOpen: (id: string) => void;
}

/** The four column wells. Columns scroll sideways, snapping, when they don't fit. */
export function Board({ tasks, isPending, onCreate, onMove, onOpen }: BoardProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  /** The card whose arrow was pressed, so focus can follow it into its new column. */
  const followRef = useRef<{ id: string; direction: MoveDirection } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const columns = useMemo(() => groupByStatus(tasks), [tasks]);

  useLayoutEffect(() => {
    const follow = followRef.current;
    const root = rootRef.current;
    if (!follow || !root) return;
    const card = root.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(follow.id)}"]`);
    if (!card) return;
    followRef.current = null;
    if (card.contains(document.activeElement)) return;
    const target =
      card.querySelector<HTMLElement>(`[data-move="${follow.direction}"]`) ??
      card.querySelector<HTMLElement>("[data-open]");
    target?.focus();
  }, [columns]);

  function move(task: Task, direction: MoveDirection) {
    const from = STATUSES.findIndex((status) => status.id === task.status);
    const to = STATUSES[from + (direction === "next" ? 1 : -1)];
    if (from < 0 || !to) return;
    const landing = columns[to.id];
    const last = landing.at(-1);
    followRef.current = { id: task.id, direction };
    setAnnouncement(
      `Moved ${task.title} to ${to.name}, position ${String(landing.length + 1)} of ${String(landing.length + 1)}`,
    );
    onMove(task.id, to.id, positionBetween(last?.position ?? null, null));
  }

  return (
    <div
      ref={rootRef}
      className="-mx-0.5 overflow-x-auto px-0.5 pb-0.5 max-md:snap-x max-md:snap-mandatory"
    >
      <div className="grid grid-cols-[repeat(4,minmax(var(--column-min-width),1fr))] items-start gap-2.5">
        {isPending ? (
          <BoardSkeleton />
        ) : (
          STATUSES.map((status, index) => (
            <Column
              key={status.id}
              status={status}
              tasks={columns[status.id]}
              previous={STATUSES[index - 1] ?? null}
              next={STATUSES[index + 1] ?? null}
              onCreate={() => {
                onCreate(status.id);
              }}
              onMove={move}
              onOpen={onOpen}
            />
          ))
        )}
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
