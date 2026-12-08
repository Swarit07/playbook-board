import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useId, type ReactNode } from "react";
import { GripIcon } from "../../../components/icons";
import type { DropMotion } from "../../board/components/dragTokens";
import type { WidgetId } from "../widgetOrder";

interface WidgetFrameProps {
  id: WidgetId;
  title: string;
  sub: string;
  /** Two columns wide where the grid has two or more. */
  wide: boolean;
  /** Its place in the entrance stagger. */
  index: number;
  motion: DropMotion;
  children: ReactNode;
}

/** A widget's pane: heading, a short note, the move handle, then its contents. */
export function WidgetFrame({ id, title, sub, wide, index, motion, children }: WidgetFrameProps) {
  const headingId = useId();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id,
    transition: motion.duration > 0 ? { duration: motion.duration, easing: motion.easing } : null,
  });

  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      data-widget={id}
      data-drag-source={isDragging ? "" : undefined}
      className={`insights-in surface-pane flex min-h-(--insights-widget-min-height) min-w-0 flex-col gap-4 rounded-pane px-5 pt-(--pane-padding) pb-5 ${
        wide ? "md:col-span-2" : ""
      } ${isDragging ? "relative z-10 opacity-(--drag-source-opacity)" : ""}`}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        animationDelay: `calc(var(--stagger-entrance) * ${String(index)})`,
      }}
    >
      <div className="flex items-center gap-2.5">
        {/* A narrow widget puts its subtitle under the title rather than cutting it. */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5">
          <h2 id={headingId} className="m-0 text-pane-title font-(--weight-semibold) text-fg-1">
            {title}
          </h2>
          <span className="min-w-0 text-meta text-fg-3">{sub}</span>
        </div>
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Move ${title} widget`}
          className="control ml-auto grid size-(--control-height-sm) flex-none cursor-grab touch-manipulation place-items-center rounded-full border-0 bg-(--pill-fill) text-fg-1 shadow-(--shadow-pill)"
        >
          <GripIcon />
        </button>
      </div>
      {children}
    </section>
  );
}
