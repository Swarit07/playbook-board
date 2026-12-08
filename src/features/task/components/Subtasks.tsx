import { DndContext } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FIELD_ERROR } from "../../../components/fields";
import { PlusIcon } from "../../../components/icons";
import { checkName } from "../../../lib/names";
import { inOrder, positionAt } from "../subtaskOrder";
import { UNSAVABLE_TEXT, type TextWriteResult } from "../data/schemas";
import { SUBTASK_TITLE_MAX, type Subtask } from "../types";
import { isLoaded, type SectionLoad } from "./sectionLoad";
import { SectionState } from "./SectionState";
import { SubtaskRow } from "./SubtaskRow";
import { useSubtaskDrag } from "./useSubtaskDrag";

interface SubtasksProps {
  subtasks: readonly Subtask[];
  /** Whether the subtasks have loaded; without it they count as loaded. */
  load?: SectionLoad;
  /** Adds one; "unsavable" keeps the text and says why at the field. */
  onAdd: (title: string) => TextWriteResult | undefined;
  onToggle: (id: string, done: boolean) => void;
  onRename: (id: string, title: string) => void;
  /** Whether a title can be saved, checked before a rename is sent; returns the error to show. */
  checkTitle?: (title: string) => string | null;
  onRemove: (id: string) => void;
  /** A new position strictly between the subtask's new neighbors. */
  onMove: (id: string, position: number) => void;
}

/**
 * The task's checklist: progress, the subtasks in order (drag, touch or keyboard to reorder),
 * and a field that adds one with Enter.
 */
export function Subtasks({
  subtasks,
  load,
  onAdd,
  onToggle,
  onRename,
  checkTitle,
  onRemove,
  onMove,
}: SubtasksProps) {
  const loaded = isLoaded(load);
  const headingId = useId();
  const errorId = useId();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const addRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const removedAt = useRef<{ id: string; index: number } | null>(null);

  const sorted = useMemo(() => inOrder(subtasks), [subtasks]);
  const ids = useMemo(() => sorted.map((subtask) => subtask.id), [sorted]);
  const byId = useMemo(() => new Map(sorted.map((subtask) => [subtask.id, subtask])), [sorted]);
  const done = sorted.filter((subtask) => subtask.is_done).length;
  const total = sorted.length;

  const drag = useSubtaskDrag({
    ids,
    titleOf: (id) => byId.get(id)?.title ?? "Subtask",
    onDrop: (id, index) => {
      const position = positionAt(sorted, id, index);
      if (position !== null) onMove(id, position);
    },
  });

  // A grip lifted by keyboard keeps focus as its row moves through the list.
  useLayoutEffect(() => {
    const id = drag.keyboardId;
    if (!id) return;
    const handle = listRef.current?.querySelector<HTMLElement>(`[data-handle="${CSS.escape(id)}"]`);
    if (handle && document.activeElement !== handle) handle.focus();
  });

  useLayoutEffect(() => {
    const removed = removedAt.current;
    if (!removed || subtasks.some((subtask) => subtask.id === removed.id)) return;
    removedAt.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLElement>("[data-remove]") ?? [];
    (buttons[Math.min(removed.index, buttons.length - 1)] ?? addRef.current)?.focus();
  }, [subtasks]);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <h3 id={headingId} className="m-0 text-meta font-(--weight-semibold) text-fg-2">
          Subtasks
        </h3>
        {total > 0 && (
          <>
            <span aria-hidden="true" className="font-mono text-meta text-fg-3">
              {done}/{total}
            </span>
            <div
              role="progressbar"
              aria-label="Subtasks done"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={done}
              aria-valuetext={`${String(done)} of ${String(total)} done`}
              className="h-0.75 flex-1 overflow-hidden rounded-full bg-(--control-fill)"
            >
              {/* A full-width fill slid in from the left: transform only, clipped by the track. */}
              <div
                className="h-full bg-success transition-[translate] duration-(--duration-drop) ease-out"
                style={{ translate: `${String((done / total) * 100 - 100)}% 0` }}
              />
            </div>
          </>
        )}
      </div>

      {!loaded && load ? (
        <SectionState load={load} what="subtasks" />
      ) : total === 0 ? (
        <p className="m-0 text-meta text-fg-3">No subtasks yet.</p>
      ) : (
        <DndContext {...drag.contextProps}>
          <SortableContext items={drag.order} strategy={verticalListSortingStrategy}>
            <ul ref={listRef} className="m-0 flex list-none flex-col p-0">
              {drag.order.flatMap((id, index) => {
                const subtask = byId.get(id);
                if (!subtask) return [];
                return [
                  <SubtaskRow
                    key={id}
                    subtask={subtask}
                    isDragging={drag.activeId === id}
                    onHandleKeyDown={drag.onHandleKeyDown(id)}
                    onToggle={(checked) => {
                      onToggle(id, checked);
                    }}
                    onRename={(title) => {
                      onRename(id, title);
                    }}
                    {...(checkTitle ? { checkTitle } : {})}
                    onRemove={() => {
                      removedAt.current = { id, index };
                      onRemove(id);
                    }}
                  />,
                ];
              })}
            </ul>
          </SortableContext>
        </DndContext>
      )}
      <p role="status" data-testid="subtask-announcer" className="sr-only">
        {drag.announcement}
      </p>

      <form
        noValidate
        className="flex flex-col gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          if (!draft.trim()) return;
          const checked = checkName(draft, SUBTASK_TITLE_MAX);
          if (!checked.ok) {
            setError(checked.error);
            return;
          }
          const result = onAdd(checked.name);
          if (result === "unsavable") {
            setError(UNSAVABLE_TEXT);
            return;
          }
          // Refused (its list is not there to add to): the text stays to send once it is.
          if (result === "refused") return;
          setDraft("");
          setError(null);
        }}
      >
        <label className="touch-target flex h-8.5 items-center gap-2 rounded-control px-2.5 shadow-(--field-ring) focus-within:shadow-(--today-ring)">
          <PlusIcon className="flex-none text-fg-3" />
          <span className="sr-only">New subtask</span>
          <input
            ref={addRef}
            type="text"
            autoComplete="off"
            value={draft}
            placeholder="Add subtask, press Enter"
            disabled={!loaded}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
            className="min-w-0 flex-1 border-0 bg-transparent p-0 font-[inherit] text-control text-fg-1 outline-none placeholder:text-fg-3"
          />
        </label>
        {error && (
          <p id={errorId} className={FIELD_ERROR}>
            {error}
          </p>
        )}
      </form>
    </section>
  );
}
