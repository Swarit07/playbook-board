import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { IconButton } from "../../../components/IconButton";
import { InlineRename } from "../../../components/InlineRename";
import { GripIcon, PencilIcon, TrashIcon } from "../../../components/icons";
import type { DropMotion } from "../../board/components/dragTokens";
import { SUBTASK_TITLE_MAX, type Subtask } from "../types";

interface SubtaskRowProps {
  /** How the row glides while a pointer drag reorders the list. */
  motion: DropMotion;
  subtask: Subtask;
  isDragging: boolean;
  /** Keyboard reorder on the grip. */
  onHandleKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onToggle: (done: boolean) => void;
  onRename: (title: string) => void;
  /** Whether a title can be saved; returns the error to show at the field. */
  checkTitle?: (title: string) => string | null;
  onRemove: () => void;
}

const quietUntilHover =
  "opacity-0 transition-opacity duration-(--duration-press) group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100";

/** One subtask: grip to reorder, a checkbox named by its title, Rename in place and Remove. */
export function SubtaskRow({
  motion,
  subtask,
  isDragging,
  onHandleKeyDown,
  onToggle,
  onRename,
  checkTitle,
  onRemove,
}: SubtaskRowProps) {
  const [editing, setEditing] = useState(false);
  const renameRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } =
    useSortable({
      id: subtask.id,
      disabled: editing,
      transition: motion.duration > 0 ? { duration: motion.duration, easing: motion.easing } : null,
    });

  useEffect(() => {
    if (editing || !returnFocus.current) return;
    returnFocus.current = false;
    renameRef.current?.focus();
  }, [editing]);

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={[
        "group -mx-1.5 flex min-h-(--control-height) items-center gap-2.5 rounded-control px-1.5",
        isDragging ? "relative z-10 bg-card-hover shadow-(--shadow-card)" : "",
      ].join(" ")}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        data-handle={subtask.id}
        onKeyDown={onHandleKeyDown}
        aria-label={`Reorder ${subtask.title}`}
        title={`Reorder ${subtask.title}`}
        className={`grid min-h-(--target-min) min-w-(--target-min) flex-none cursor-grab touch-none place-items-center rounded-control border-0 bg-transparent p-0 text-fg-3 pointer-coarse:-my-2.5 pointer-coarse:min-h-(--target-touch) pointer-coarse:min-w-(--target-touch) ${quietUntilHover}`}
      >
        <GripIcon />
      </button>
      {editing ? (
        <InlineRename
          name={subtask.title}
          max={SUBTASK_TITLE_MAX}
          onSave={onRename}
          {...(checkTitle ? { validate: checkTitle } : {})}
          onDone={() => {
            returnFocus.current = true;
            setEditing(false);
          }}
        />
      ) : (
        <>
          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-1 text-body pointer-coarse:min-h-(--target-touch)">
            <input
              type="checkbox"
              checked={subtask.is_done}
              onChange={(event) => {
                onToggle(event.target.checked);
              }}
              className="m-0 size-3.75 flex-none cursor-pointer accent-accent"
            />
            <span
              className={`min-w-0 [overflow-wrap:anywhere] ${subtask.is_done ? "text-fg-3 line-through" : "text-fg-1"}`}
            >
              {subtask.title}
            </span>
          </label>
          <span className={`flex flex-none gap-0.5 ${quietUntilHover}`}>
            <IconButton
              ref={renameRef}
              label={`Rename ${subtask.title}`}
              className="bg-transparent text-fg-2"
              onClick={() => {
                setEditing(true);
              }}
            >
              <PencilIcon />
            </IconButton>
            <IconButton
              label={`Remove ${subtask.title}`}
              data-remove
              className="bg-transparent text-fg-2"
              onClick={onRemove}
            >
              <TrashIcon />
            </IconButton>
          </span>
        </>
      )}
    </li>
  );
}
