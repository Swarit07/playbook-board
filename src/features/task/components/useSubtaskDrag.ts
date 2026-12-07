import {
  closestCenter,
  KeyboardCode,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DndContextProps,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { useRef, useState } from "react";
import { readDragTokens } from "../../board/components/dragTokens";
import { moveId } from "../subtaskOrder";

export const SUBTASK_DRAG_INSTRUCTIONS =
  "Press Space to pick up a subtask. Use the up and down arrows to move it, Space to drop it, or Escape to cancel.";

/** Arrow keys and the step each takes through the list. */
const KEY_STEPS: Readonly<Record<string, number>> = { ArrowUp: -1, ArrowDown: 1 };

const silent = {
  onDragStart: () => undefined,
  onDragOver: () => undefined,
  onDragEnd: () => undefined,
  onDragCancel: () => undefined,
};

interface SubtaskDragOptions {
  /** Subtask ids in display order. */
  ids: readonly string[];
  titleOf: (id: string) => string;
  /** A drop that changed the order: the subtask and its new index. */
  onDrop: (id: string, index: number) => void;
}

/**
 * Reordering one list of subtasks by pointer, touch (press and hold) and keyboard (Space, arrows,
 * Space; Escape cancels). The keyboard steps through the list itself rather than by measured
 * rectangles, and every step is announced with the subtask's title and place.
 */
export function useSubtaskDrag({ ids, titleOf, onDrop }: SubtaskDragOptions) {
  const [tokens] = useState(readDragTokens);
  const [order, setOrder] = useState<string[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const orderRef = useRef<string[] | null>(null);
  const keyboardRef = useRef(false);

  const shown = order ?? [...ids];
  const place = (list: readonly string[], id: string) =>
    `position ${String(list.indexOf(id) + 1)} of ${String(list.length)}`;

  const update = (next: string[] | null) => {
    orderRef.current = next;
    setOrder(next);
  };

  const coordinateGetter: KeyboardCoordinateGetter = (event, { active, currentCoordinates }) => {
    const current = orderRef.current;
    const step = KEY_STEPS[event.code] ?? 0;
    if (!current || !active || step === 0) return undefined;
    event.preventDefault();
    const id = String(active);
    const index = current.indexOf(id) + step;
    if (index < 0 || index >= current.length) return currentCoordinates;
    const next = moveId(current, id, index);
    update(next);
    setAnnouncement(`${titleOf(id)}, ${place(next, id)}.`);
    return currentCoordinates;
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

  /** A keyboard drag places the subtask itself; a pointer uses the nearest row. */
  const collisionDetection: CollisionDetection = (args) =>
    keyboardRef.current ? [{ id: args.active.id }] : closestCenter(args);

  const end = () => {
    update(null);
    setActiveId(null);
  };

  const contextProps: DndContextProps = {
    sensors,
    collisionDetection,
    accessibility: {
      announcements: silent,
      screenReaderInstructions: { draggable: SUBTASK_DRAG_INSTRUCTIONS },
    },
    onDragStart: ({ active, activatorEvent }) => {
      const id = String(active.id);
      keyboardRef.current = activatorEvent instanceof KeyboardEvent;
      const start = [...ids];
      update(start);
      setActiveId(id);
      setAnnouncement(`Picked up ${titleOf(id)}, ${place(start, id)}.`);
    },
    onDragOver: ({ active, over }) => {
      const current = orderRef.current;
      if (keyboardRef.current || !current || !over || over.id === active.id) return;
      const id = String(active.id);
      const next = moveId(current, id, current.indexOf(String(over.id)));
      update(next);
      setAnnouncement(`${titleOf(id)}, ${place(next, id)}.`);
    },
    onDragEnd: ({ active }) => {
      const id = String(active.id);
      const final = orderRef.current ?? [...ids];
      setAnnouncement(`Dropped ${titleOf(id)} at ${place(final, id)}.`);
      const index = final.indexOf(id);
      end();
      if (index !== ids.indexOf(id)) onDrop(id, index);
    },
    onDragCancel: ({ active }) => {
      const id = String(active.id);
      setAnnouncement(`Reorder cancelled. ${titleOf(id)} is back at ${place(ids, id)}.`);
      end();
    },
  };

  return { contextProps, order: shown, activeId, announcement };
}
