import { DndContext, DragOverlay, defaultDropAnimationSideEffects } from "@dnd-kit/core";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BoardSkeleton } from "./BoardSkeleton";
import { Column } from "./Column";
import { announceDrop } from "./dragAnnouncements";
import { dropToMove, type MoveTarget } from "./dropToMove";
import { groupByStatus, STATUSES, type Task, type TaskStatus } from "./statuses";
import { TaskCard, type MoveDirection } from "./TaskCard";
import { useBoardDrag } from "./useBoardDrag";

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

/** What to focus once a moved card has re-rendered in its new place. */
type Follow = { id: string; focus: MoveDirection | "open" };

/**
 * A card moved with its arrows, whose focus travels with it. The move may reach `tasks` a moment
 * later, and may be rolled back after that; each time the card re-renders in another column its
 * focused control is lost, so it is given back. Ends once focus or a click goes anywhere else.
 */
type Keep = { id: string; control: MoveDirection };

/** A drop shown until the next `tasks` arrive, so the card never flashes back to where it was. */
type Landed = MoveTarget & { id: string; over: Task[] };

/**
 * The four column wells, with drag and drop and the arrow buttons. Columns scroll sideways,
 * snapping, when they don't fit.
 */
export function Board({ tasks, isPending, onCreate, onMove, onOpen }: BoardProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const followRef = useRef<Follow | null>(null);
  const keepRef = useRef<Keep | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [landed, setLanded] = useState<Landed | null>(null);

  const columns = useMemo(() => {
    const shown =
      landed?.over === tasks
        ? tasks.map((t) =>
            t.id === landed.id ? { ...t, status: landed.status, position: landed.position } : t,
          )
        : tasks;
    return groupByStatus(shown);
  }, [tasks, landed]);

  const drag = useBoardDrag({
    columns,
    scrollerRef: rootRef,
    announce: setAnnouncement,
    onDropped: (id, move) => {
      followRef.current = { id, focus: "open" };
      if (!move) return;
      setLanded({ id, ...move, over: tasks });
      onMove(id, move.status, move.position);
    },
  });

  useLayoutEffect(() => {
    const follow = followRef.current;
    const root = rootRef.current;
    if (!follow || !root || drag.activeId) return;
    const card = root.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(follow.id)}"]`);
    if (!card) return;
    followRef.current = null;
    if (card.contains(document.activeElement)) return;
    const target =
      card.querySelector<HTMLElement>(`[data-move="${follow.focus}"]`) ??
      card.querySelector<HTMLElement>("[data-open]");
    target?.focus();
  });

  useLayoutEffect(() => {
    const keep = keepRef.current;
    const root = rootRef.current;
    if (!keep || !root) return;
    const card = root.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(keep.id)}"]`);
    const active = document.activeElement;
    if (card?.contains(active)) return;
    // Focus went somewhere else on purpose: let it be.
    if (active && active !== document.body) {
      keepRef.current = null;
      return;
    }
    const target =
      card?.querySelector<HTMLElement>(`[data-move="${keep.control}"]`) ??
      card?.querySelector<HTMLElement>("[data-open]");
    target?.focus();
  });

  useEffect(() => {
    // A click or focus anywhere outside the card ends the watch, so a later re-render never pulls
    // focus back: not even after focus moved to a toast's button and fell to the page when the
    // toast closed.
    const release = (event: Event) => {
      const keep = keepRef.current;
      const card =
        keep && rootRef.current?.querySelector(`[data-task-id="${CSS.escape(keep.id)}"]`);
      if (!card?.contains(event.target as Node)) keepRef.current = null;
    };
    document.addEventListener("pointerdown", release, true);
    document.addEventListener("focusin", release, true);
    return () => {
      document.removeEventListener("pointerdown", release, true);
      document.removeEventListener("focusin", release, true);
    };
  }, []);

  function moveByArrow(task: Task, direction: MoveDirection) {
    const from = STATUSES.findIndex((status) => status.id === task.status);
    const to = STATUSES[from + (direction === "next" ? 1 : -1)];
    if (from < 0 || !to) return;
    const move = dropToMove(columns, task.id, to.id, Number.MAX_SAFE_INTEGER);
    if (!move) return;
    const total = columns[to.id].length + 1;
    keepRef.current = { id: task.id, control: direction };
    setAnnouncement(
      announceDrop({ title: task.title, column: to.name, position: total, total }, true),
    );
    onMove(task.id, move.status, move.position);
  }

  const byId = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const tasksIn = (status: TaskStatus): Task[] =>
    drag.lists
      ? drag.lists[status].flatMap((id) => {
          const task = byId.get(id);
          return task ? [task] : [];
        })
      : columns[status];
  const lifted = drag.activeId ? byId.get(drag.activeId) : undefined;
  const settle = drag.motion.duration
    ? {
        duration: drag.motion.duration,
        easing: drag.motion.easing,
        sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: "0" } } }),
      }
    : null;

  return (
    <div
      ref={rootRef}
      // While the skeleton shows there is nothing to focus, so it clips instead of scrolling: a
      // scroll area with no stop in it can't be scrolled from the keyboard.
      className={`-mx-0.5 px-0.5 pb-0.5 max-md:snap-x max-md:snap-mandatory ${isPending ? "overflow-x-hidden" : "overflow-x-auto"}`}
    >
      <div className="grid grid-cols-[repeat(4,minmax(var(--column-min-width),1fr))] items-start gap-2.5">
        {isPending ? (
          <BoardSkeleton />
        ) : (
          <DndContext {...drag.contextProps}>
            {STATUSES.map((status, index) => (
              <Column
                key={status.id}
                status={status}
                tasks={tasksIn(status.id)}
                previous={STATUSES[index - 1] ?? null}
                next={STATUSES[index + 1] ?? null}
                isTarget={drag.targetStatus === status.id}
                motion={drag.motion}
                onCreate={() => {
                  onCreate(status.id);
                }}
                onMove={moveByArrow}
                onOpen={onOpen}
              />
            ))}
            {createPortal(
              <DragOverlay dropAnimation={settle}>
                {lifted && (
                  <TaskCard
                    task={lifted}
                    previous={null}
                    next={null}
                    done={lifted.status === "done"}
                    appearance="overlay"
                    onMove={() => undefined}
                    onOpen={() => undefined}
                  />
                )}
              </DragOverlay>,
              document.body,
            )}
          </DndContext>
        )}
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
