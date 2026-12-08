import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext } from "@dnd-kit/sortable";
import { useRef, useState } from "react";
import { GripIcon } from "../../../components/icons";
import { readDragTokens, type DragTokens } from "../../board/components/dragTokens";
import type { Task } from "../../board/data/types";
import type { Label } from "../../labels/types";
import {
  announceWidgetCancel,
  announceWidgetDrop,
  announceWidgetLift,
  announceWidgetMove,
  LAYOUT_RESET,
  WIDGET_DRAG_INSTRUCTIONS,
} from "../widgetAnnouncements";
import { clearOrder, DEFAULT_ORDER, readOrder, writeOrder, type WidgetId } from "../widgetOrder";
import "./insights.css";
import { WidgetFrame } from "./WidgetFrame";
import {
  ByLabelWidget,
  CompletionWidget,
  DueNextWidget,
  FlowWidget,
  PriorityMixWidget,
  SessionWidget,
  type SessionInfo,
} from "./widgets";

export interface InsightsGridProps {
  tasks: readonly Task[];
  today: string;
  labels: readonly Label[];
  /** Task id to label ids. */
  taskLabels: ReadonlyMap<string, readonly string[]>;
  session: SessionInfo;
  /** Where this guest's widget order is kept; the page passes a per-guest key. */
  storageKey: string;
  /** Defaults to the browser's localStorage, when the browser allows it. */
  storage?: Storage | null;
  onOpenTask: (id: string) => void;
}

/** Each widget's heading and note, from the mockup. Flow is two columns wide. */
const WIDGETS: Readonly<Record<WidgetId, { title: string; sub: string; wide: boolean }>> = {
  flow: { title: "Flow", sub: "Tasks per column", wide: true },
  completion: { title: "Completion", sub: "Whole board", wide: false },
  by_label: { title: "By label", sub: "All tasks", wide: false },
  due_next: { title: "Due next", sub: "Open tasks with dates", wide: false },
  priority_mix: { title: "Priority mix", sub: "Open tasks", wide: false },
  session: { title: "Session", sub: "Auth and data", wide: false },
};

/** Arrow keys step one place through the order, whatever the widgets' widths. */
const KEY_STEPS: Partial<Record<string, 1 | -1>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/** The browser's localStorage, or null where reaching it throws (blocked or private modes). */
function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The Insights widgets in a grid the guest can rearrange by pointer, touch or keyboard. The
 * order is kept per guest in local storage; "Reset layout" restores the default and forgets it.
 */
export function InsightsGrid({
  tasks,
  today,
  labels,
  taskLabels,
  session,
  storageKey,
  storage,
  onOpenTask,
}: InsightsGridProps) {
  const [store] = useState(() => (storage === undefined ? browserStorage() : storage));
  const [tokens] = useState<DragTokens>(readDragTokens);
  /** No glide while a keyboard drag steps a widget: each press lands at once. */
  const [keyboardDrag, setKeyboardDrag] = useState(false);
  const motion = keyboardDrag ? { ...tokens.motion, duration: 0 } : tokens.motion;
  const [order, setOrder] = useState<WidgetId[]>(() => readOrder(store, storageKey));
  const [orderKey, setOrderKey] = useState(storageKey);
  const [status, setStatus] = useState("");
  /** Where the lifted widget was last over, so only a real change is announced. */
  const lastOverRef = useRef<UniqueIdentifier | null>(null);

  // Another guest's key: their own order, read afresh.
  if (orderKey !== storageKey) {
    setOrderKey(storageKey);
    setOrder(readOrder(store, storageKey));
  }

  /**
   * One arrow press, one place: the lifted widget's center goes to the center of the widget
   * before or after its current spot. Null at either end. dnd kit's own grid stepping can jump
   * several places when a two-column widget moves among single ones.
   */
  const coordinateGetter: KeyboardCoordinateGetter = (event, { context }) => {
    const step = KEY_STEPS[event.code];
    const active = context.active;
    if (!step || !active) return undefined;
    event.preventDefault();
    const from = order.indexOf((context.over?.id ?? active.id) as WidgetId);
    const target = order[from + step];
    const rect = target ? context.droppableRects.get(target) : undefined;
    const size = active.rect.current.initial;
    if (!rect || !size) return undefined;
    return {
      x: rect.left + rect.width / 2 - size.width / 2,
      y: rect.top + rect.height / 2 - size.height / 2,
    };
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: tokens.distance } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: tokens.pressDelay, tolerance: tokens.pressTolerance },
    }),
    useSensor(KeyboardSensor, { coordinateGetter }),
  );

  const spot = (id: UniqueIdentifier, at: UniqueIdentifier = id) => ({
    title: WIDGETS[id as WidgetId].title,
    position: order.indexOf(at as WidgetId) + 1,
    total: order.length,
  });

  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      lastOverRef.current = active.id;
      return announceWidgetLift(spot(active.id));
    },
    onDragOver: ({ active, over }) => {
      if (!over || over.id === lastOverRef.current) return undefined;
      lastOverRef.current = over.id;
      return announceWidgetMove(spot(active.id, over.id));
    },
    onDragEnd: ({ active, over }) =>
      announceWidgetDrop(spot(active.id, over?.id ?? active.id), !!over && over.id !== active.id),
    onDragCancel: ({ active }) => announceWidgetCancel(spot(active.id)),
  };

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || over.id === active.id) return;
    const next = arrayMove(
      order,
      order.indexOf(active.id as WidgetId),
      order.indexOf(over.id as WidgetId),
    );
    setOrder(next);
    writeOrder(store, storageKey, next);
  }

  function reset() {
    setOrder([...DEFAULT_ORDER]);
    clearOrder(store, storageKey);
    setStatus(LAYOUT_RESET);
  }

  const taskCount = tasks.length;
  const body = (id: WidgetId) => {
    switch (id) {
      case "flow":
        return <FlowWidget tasks={tasks} />;
      case "completion":
        return <CompletionWidget tasks={tasks} today={today} />;
      case "by_label":
        return <ByLabelWidget tasks={tasks} labels={labels} taskLabels={taskLabels} />;
      case "due_next":
        return <DueNextWidget tasks={tasks} today={today} onOpenTask={onOpenTask} />;
      case "priority_mix":
        return <PriorityMixWidget tasks={tasks} />;
      case "session":
        return <SessionWidget session={session} taskCount={taskCount} />;
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
        <span className="flex items-center gap-2 text-(length:--text-meta-lg) text-fg-3">
          <GripIcon className="flex-none" />
          Drag a handle to rearrange
        </span>
        <button
          type="button"
          onClick={reset}
          className="control h-8.5 cursor-pointer rounded-full border-0 bg-(--pill-fill) px-4 text-control shadow-(--shadow-pill) font-(--weight-medium) text-fg-1"
        >
          Reset layout
        </button>
        <span data-testid="insights-status" role="status" className="sr-only">
          {status}
        </span>
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        accessibility={{
          announcements,
          screenReaderInstructions: { draggable: WIDGET_DRAG_INSTRUCTIONS },
        }}
        onDragStart={({ activatorEvent }) => {
          setStatus("");
          setKeyboardDrag(activatorEvent instanceof KeyboardEvent);
        }}
        onDragEnd={(event) => {
          onDragEnd(event);
          // Once the drop has rendered without motion, pointer drags glide again.
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              setKeyboardDrag(false);
            });
          });
        }}
        onDragCancel={() => {
          requestAnimationFrame(() => {
            setKeyboardDrag(false);
          });
        }}
      >
        <SortableContext items={order} strategy={rectSortingStrategy}>
          <div className="grid grid-flow-row-dense grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {order.map((id, index) => (
              <WidgetFrame key={id} id={id} index={index} motion={motion} {...WIDGETS[id]}>
                {body(id)}
              </WidgetFrame>
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}
