import {
  closestCenter,
  getFirstCollision,
  KeyboardCode,
  KeyboardSensor,
  MeasuringStrategy,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type ClientRect,
  type CollisionDetection,
  type DndContextProps,
  type KeyboardCoordinateGetter,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { useEffect, useRef, useState, type RefObject } from "react";
import {
  announceCancel,
  announceDrop,
  announceLift,
  announceMove,
  DRAG_INSTRUCTIONS,
  type Spot,
} from "./dragAnnouncements";
import { readDragTokens, type DragTokens } from "./dragTokens";
import { dropToMove, type MoveTarget } from "./dropToMove";
import { useEdgeScroll } from "./useEdgeScroll";
import { columnDropId, STATUSES, statusOfDropId, type Task, type TaskStatus } from "./statuses";

/** Task ids per column, in display order, while a drag is under way. */
export type Lists = Record<TaskStatus, string[]>;

const idsOf = (columns: Record<TaskStatus, readonly Task[]>): Lists => ({
  todo: columns.todo.map((task) => task.id),
  in_progress: columns.in_progress.map((task) => task.id),
  in_review: columns.in_review.map((task) => task.id),
  done: columns.done.map((task) => task.id),
});

export function containerOf(lists: Lists, id: string): TaskStatus | null {
  return statusOfDropId(id) ?? STATUSES.find((status) => lists[status.id].includes(id))?.id ?? null;
}

function moveId(lists: Lists, id: string, to: TaskStatus, index: number): Lists {
  const next = idsOf({ todo: [], in_progress: [], in_review: [], done: [] });
  for (const { id: status } of STATUSES) next[status] = lists[status].filter((x) => x !== id);
  next[to].splice(index, 0, id);
  return next;
}

/**
 * Where the dragged card would land: its column and index among that column's cards. Over
 * another card in the same column, it takes that card's place, as the sortable list shows it.
 */
function landing(lists: Lists, activeId: string, overId: string | null) {
  const status = containerOf(lists, activeId);
  if (!status) return null;
  const list = lists[status];
  const overIndex = overId && overId !== activeId ? list.indexOf(overId) : -1;
  return { status, index: overIndex >= 0 ? overIndex : list.indexOf(activeId), total: list.length };
}

type Step = "up" | "down" | "left" | "right";

/** Arrow keys and the step each takes. */
const KEY_STEPS: Partial<Record<string, Step>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

/**
 * One keyboard step: up and down within the column, or left and right to the same row of the
 * neighboring column (its bottom if it is shorter). Null at an edge.
 */
function stepTarget(lists: Lists, id: string, from: TaskStatus, step: Step) {
  const list = lists[from];
  const at = list.indexOf(id);
  if (step === "down") return at < list.length - 1 ? { to: from, index: at + 1 } : null;
  if (step === "up") return at > 0 ? { to: from, index: at - 1 } : null;
  const neighbor = STATUSES[STATUSES.findIndex((s) => s.id === from) + (step === "right" ? 1 : -1)];
  return neighbor ? { to: neighbor.id, index: Math.min(at, lists[neighbor.id].length) } : null;
}

const nameOf = (status: TaskStatus) => STATUSES.find((info) => info.id === status)?.name ?? "";

/** dnd kit's own live region stays quiet: the board's region speaks for every move path. */
const silent: Announcements = {
  onDragStart: () => undefined,
  onDragMove: () => undefined,
  onDragOver: () => undefined,
  onDragEnd: () => undefined,
  onDragCancel: () => undefined,
};

interface BoardDragOptions {
  columns: Record<TaskStatus, Task[]>;
  announce: (text: string) => void;
  /** A finished drag: the move to make (null for the same place), so the board can keep focus. */
  onDropped: (id: string, move: MoveTarget | null) => void;
  /** The board's sideways scroller, stepped one column at a time during a drag. */
  scrollerRef: RefObject<HTMLElement | null>;
}

/**
 * Drag and drop for the board: pointer, touch and keyboard, one live region, positions from
 * the drop table. Returns the props for `DndContext` and what the columns need to render.
 */
export function useBoardDrag({ columns, announce, onDropped, scrollerRef }: BoardDragOptions) {
  const [tokens] = useState<DragTokens>(readDragTokens);
  const edge = useEdgeScroll(scrollerRef, { zone: tokens.edgeZone, dwell: tokens.edgeDwell });
  const [motion, setMotion] = useState(tokens.motion);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [lists, setLists] = useState<Lists | null>(null);

  // dnd kit calls the collision and keyboard functions outside React's render, so they read refs.
  const listsRef = useRef<Lists | null>(null);
  const columnsRef = useRef(columns);
  const keyboardRef = useRef(false);
  const lastOverRef = useRef<UniqueIdentifier | null>(null);
  const changedColumnRef = useRef(false);
  const lastSpokenRef = useRef("");

  useEffect(() => {
    columnsRef.current = columns;
  }, [columns]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      changedColumnRef.current = false;
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [lists]);

  function titleOf(id: string) {
    for (const { id: status } of STATUSES) {
      const task = columnsRef.current[status].find((t) => t.id === id);
      if (task) return task.title;
    }
    return "";
  }

  function spot(id: string, status: TaskStatus, index: number, total: number): Spot {
    return { title: titleOf(id), column: nameOf(status), position: index + 1, total };
  }

  function setBoth(next: Lists | null) {
    listsRef.current = next;
    setLists(next);
  }

  function speakMove(next: Lists, id: string, overId: string | null) {
    const where = landing(next, id, overId);
    if (!where) return;
    const text = announceMove(spot(id, where.status, where.index, where.total));
    if (text === lastSpokenRef.current) return;
    lastSpokenRef.current = text;
    announce(text);
  }

  function reset() {
    edge.end();
    // A keyboard drag moved with no motion; once its drop has rendered, the glide comes back for
    // pointer drags and for cards that change place later.
    if (keyboardRef.current) {
      const restored = readDragTokens().motion;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setMotion(restored);
        });
      });
    }
    keyboardRef.current = false;
    lastOverRef.current = null;
    setActiveId(null);
    setBoth(null);
  }

  /** Arrow keys move the lifted card one place: up and down a column, or across to the same row. */
  const coordinateGetter: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
    const current = listsRef.current;
    const active = context.active;
    const step = KEY_STEPS[event.code];
    if (!current || !active || !step) return undefined;
    event.preventDefault();

    const id = String(active.id);
    const from = containerOf(current, id);
    if (!from) return undefined;
    const destination = stepTarget(current, id, from, step);
    if (!destination) return undefined;
    const { to, index } = destination;

    const target = slotRect(context.droppableRects, current, id, to, index);
    const next = moveId(current, id, to, index);
    setBoth(next);
    speakMove(next, id, null);
    return target ? { x: target.left, y: target.top } : currentCoordinates;
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: tokens.distance } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: tokens.pressDelay, tolerance: tokens.pressTolerance },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter,
      keyboardCodes: {
        start: [KeyboardCode.Space],
        cancel: [KeyboardCode.Esc, KeyboardCode.Tab],
        end: [KeyboardCode.Space, KeyboardCode.Enter],
      },
    }),
  );

  /**
   * Keyboard drags place the card themselves, so the card is always over itself. Pointer drags
   * use the card under the pointer, or the nearest card in the column under it, or the column.
   */
  const collisionDetection: CollisionDetection = (args) => {
    if (keyboardRef.current) return [{ id: args.active.id }];
    const current = listsRef.current;
    const within = pointerWithin(args);
    const hits = within.length > 0 ? within : rectIntersection(args);
    let overId = getFirstCollision(hits, "id");
    if (overId != null) {
      const column = statusOfDropId(String(overId));
      const items = column && current ? current[column] : [];
      if (items.length > 0) {
        const nearest = closestCenter({
          ...args,
          droppableContainers: args.droppableContainers.filter((c) => items.includes(String(c.id))),
        })[0];
        if (nearest) overId = nearest.id;
      }
      lastOverRef.current = overId;
      return [{ id: overId }];
    }
    if (changedColumnRef.current) lastOverRef.current = args.active.id;
    return lastOverRef.current != null ? [{ id: lastOverRef.current }] : [];
  };

  const contextProps: DndContextProps = {
    sensors,
    collisionDetection,
    measuring: { droppable: { strategy: MeasuringStrategy.Always } },
    autoScroll: { canScroll: edge.canAutoScroll },
    accessibility: {
      announcements: silent,
      screenReaderInstructions: { draggable: DRAG_INSTRUCTIONS },
    },
    onDragStart: ({ active, activatorEvent }) => {
      const id = String(active.id);
      const base = idsOf(columnsRef.current);
      keyboardRef.current = activatorEvent instanceof KeyboardEvent;
      const motionNow = readDragTokens().motion;
      // A keyboard drag is repeated step by step, so each step and the drop land at once.
      setMotion(keyboardRef.current ? { ...motionNow, duration: 0 } : motionNow);
      // Keyboard drags scroll through dnd kit's keyboard sensor; only pointers use the edge.
      edge.begin(keyboardRef.current ? null : activatorEvent, motionNow.duration > 0);
      setActiveId(id);
      setBoth(base);
      const where = landing(base, id, null);
      if (!where) return;
      lastSpokenRef.current = announceMove(spot(id, where.status, where.index, where.total));
      announce(announceLift(spot(id, where.status, where.index, where.total)));
    },
    onDragMove: ({ delta }) => {
      edge.move(delta.x);
    },
    onDragOver: ({ active, over }) => {
      const current = listsRef.current;
      if (keyboardRef.current || !current || !over) return;
      const id = String(active.id);
      const overId = String(over.id);
      const from = containerOf(current, id);
      const to = containerOf(current, overId);
      if (!from || !to) return;
      let next = current;
      if (from !== to) {
        // Entering another column: above the card under the pointer, below it past its middle.
        const target = current[to];
        const overIndex = target.indexOf(overId);
        const translated = active.rect.current.translated;
        const below = translated ? translated.top > over.rect.top + over.rect.height / 2 : false;
        const index = overIndex >= 0 ? overIndex + (below ? 1 : 0) : target.length;
        next = moveId(current, id, to, index);
        changedColumnRef.current = true;
        setBoth(next);
      }
      speakMove(next, id, overId);
    },
    onDragEnd: ({ active, over }) => {
      const id = String(active.id);
      const current = listsRef.current;
      const overId = keyboardRef.current ? id : over ? String(over.id) : null;
      const where = current && overId ? landing(current, id, overId) : null;
      reset();
      if (!where) {
        cancel(id);
        return;
      }
      const move = dropToMove(columnsRef.current, id, where.status, where.index);
      announce(announceDrop(spot(id, where.status, where.index, where.total), move !== null));
      onDropped(id, move);
    },
    onDragCancel: ({ active }) => {
      reset();
      cancel(String(active.id));
    },
  };

  function cancel(id: string) {
    const where = landing(idsOf(columnsRef.current), id, null);
    if (where) announce(announceCancel(spot(id, where.status, where.index, where.total)));
  }

  return {
    contextProps,
    activeId,
    lists,
    motion,
    targetStatus: activeId && lists ? containerOf(lists, activeId) : null,
  };
}

/** Where the card will sit after a keyboard step, measured before the step, for the lifted copy. */
function slotRect(
  rects: Map<UniqueIdentifier, ClientRect>,
  lists: Lists,
  id: string,
  to: TaskStatus,
  index: number,
): { left: number; top: number } | null {
  const others = lists[to].filter((x) => x !== id);
  const below = others[index];
  const above = others[index - 1];
  const belowRect = below ? rects.get(below) : undefined;
  if (belowRect) return belowRect;
  const aboveRect = above ? rects.get(above) : undefined;
  if (aboveRect) return { left: aboveRect.left, top: aboveRect.bottom };
  return rects.get(columnDropId(to)) ?? null;
}
