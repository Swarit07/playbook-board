import {
  closestCenter,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DndContextProps,
} from "@dnd-kit/core";
import { useRef, useState, type KeyboardEvent } from "react";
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
 * Reordering one list of subtasks. Pointer and press-and-hold touch go through dnd kit. The
 * keyboard is handled on the grip itself (Space lifts, arrows move, Space or Enter drops,
 * Escape or Tab cancels), because the drawer's dialog keeps key events from reaching the
 * document, where dnd kit's keyboard sensor listens. Every step is announced by title.
 */
export function useSubtaskDrag({ ids, titleOf, onDrop }: SubtaskDragOptions) {
  const [tokens] = useState(readDragTokens);
  const [order, setOrder] = useState<string[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const orderRef = useRef<string[] | null>(null);
  const keyboardRef = useRef<string | null>(null);
  const [keyboardId, setKeyboardId] = useState<string | null>(null);

  const lift = (id: string | null) => {
    keyboardRef.current = id;
    setKeyboardId(id);
  };

  const place = (list: readonly string[], id: string) =>
    `position ${String(list.indexOf(id) + 1)} of ${String(list.length)}`;

  const update = (next: string[] | null) => {
    orderRef.current = next;
    setOrder(next);
  };

  const begin = (id: string) => {
    const start = [...ids];
    update(start);
    setActiveId(id);
    setAnnouncement(`Picked up ${titleOf(id)}, ${place(start, id)}.`);
  };

  const step = (id: string, next: string[]) => {
    update(next);
    setAnnouncement(`${titleOf(id)}, ${place(next, id)}.`);
  };

  const finish = (id: string) => {
    const final = orderRef.current ?? [...ids];
    setAnnouncement(`Dropped ${titleOf(id)} at ${place(final, id)}.`);
    const index = final.indexOf(id);
    update(null);
    setActiveId(null);
    lift(null);
    if (index !== ids.indexOf(id)) onDrop(id, index);
  };

  const cancel = (id: string) => {
    setAnnouncement(`Reorder cancelled. ${titleOf(id)} is back at ${place(ids, id)}.`);
    update(null);
    setActiveId(null);
    lift(null);
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: tokens.distance } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: tokens.pressDelay, tolerance: tokens.pressTolerance },
    }),
  );

  const contextProps: DndContextProps = {
    sensors,
    collisionDetection: closestCenter,
    accessibility: {
      announcements: silent,
      screenReaderInstructions: { draggable: SUBTASK_DRAG_INSTRUCTIONS },
    },
    onDragStart: ({ active }) => {
      begin(String(active.id));
    },
    onDragOver: ({ active, over }) => {
      const current = orderRef.current;
      if (!current || !over || over.id === active.id) return;
      const id = String(active.id);
      step(id, moveId(current, id, current.indexOf(String(over.id))));
    },
    onDragEnd: ({ active }) => {
      finish(String(active.id));
    },
    onDragCancel: ({ active }) => {
      cancel(String(active.id));
    },
  };

  /** Key handling for one subtask's grip. */
  const onHandleKeyDown = (id: string) => (event: KeyboardEvent<HTMLElement>) => {
    const lifted = keyboardRef.current === id;
    if (!lifted) {
      if (event.key !== " " || activeId) return;
      event.preventDefault();
      lift(id);
      begin(id);
      return;
    }
    const current = orderRef.current ?? [...ids];
    const move = KEY_STEPS[event.key];
    if (move !== undefined) {
      event.preventDefault();
      const index = current.indexOf(id) + move;
      if (index >= 0 && index < current.length) step(id, moveId(current, id, index));
      return;
    }
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      finish(id);
    } else if (event.key === "Escape") {
      // Cancels the reorder only, not the drawer around it.
      event.preventDefault();
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      cancel(id);
    } else if (event.key === "Tab") {
      cancel(id);
    }
  };

  return {
    contextProps,
    order: order ?? [...ids],
    activeId,
    /** The subtask lifted by keyboard, whose grip keeps focus as it moves. */
    keyboardId,
    announcement,
    onHandleKeyDown,
    /** How rows glide while a pointer drags one; keyboard moves reorder at once. */
    motion: tokens.motion,
  };
}
