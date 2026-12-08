import { Popover } from "@base-ui/react/popover";
import { useLayoutEffect, useRef } from "react";
import { PencilIcon } from "../../../components/icons";
import type { LabelColor } from "../../../lib/colors";
import { sameName } from "../../../lib/names";
import type { Label } from "../types";
import { LabelEditRow } from "./LabelEditRow";

export interface LabelEdits {
  onRename: (id: string, name: string) => void;
  onRecolor: (id: string, color: LabelColor) => void;
  onDelete: (id: string) => void;
}

interface LabelEditorProps extends LabelEdits {
  labels: readonly Label[];
  /** Set while the labels cannot be used yet: disabled, and its name says why. */
  status?: "loading" | "unavailable";
}

/** "Edit labels": a popover listing every label with rename, recolor and delete. */
export function LabelEditor({ labels, onRename, onRecolor, onDelete, status }: LabelEditorProps) {
  const name = status ? `Edit labels: ${status}` : "Edit labels";
  const listRef = useRef<HTMLUListElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const deletedAt = useRef<{ id: string; index: number } | null>(null);

  useLayoutEffect(() => {
    const deleted = deletedAt.current;
    if (!deleted || labels.some((label) => label.id === deleted.id)) return;
    deletedAt.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLElement>("[data-delete]") ?? [];
    (buttons[Math.min(deleted.index, buttons.length - 1)] ?? popupRef.current)?.focus();
  }, [labels]);

  return (
    <Popover.Root>
      <Popover.Trigger
        disabled={status !== undefined}
        aria-label={name}
        title={name}
        className="control grid min-h-(--target-min) min-w-(--target-min) flex-none cursor-pointer place-items-center rounded-control border-0 bg-transparent p-0 text-fg-2 pointer-coarse:-my-2.5 pointer-coarse:min-h-(--target-touch) pointer-coarse:min-w-(--target-touch)"
      >
        <PencilIcon />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} align="end" className="z-50">
          <Popover.Popup
            ref={popupRef}
            aria-label="Edit labels"
            tabIndex={-1}
            className="surface-float flex w-72 max-w-(--available-width) flex-col gap-1 rounded-card p-2 outline-none origin-(--transform-origin) transition-[opacity,scale] duration-(--duration-popover) ease-out data-ending-style:scale-(--scale-popover) data-ending-style:opacity-0 data-starting-style:scale-(--scale-popover) data-starting-style:opacity-0"
          >
            {labels.length === 0 ? (
              <p className="m-0 px-1 py-1.5 text-meta text-fg-2">
                No labels yet. Type a name in the label list to create one.
              </p>
            ) : (
              <ul ref={listRef} aria-label="Labels" className="m-0 flex list-none flex-col p-0">
                {labels.map((label, index) => (
                  <LabelEditRow
                    key={label.id}
                    label={label}
                    validateName={(name) =>
                      labels.some((other) => other.id !== label.id && sameName(other.name, name))
                        ? "Another label has this name."
                        : null
                    }
                    onRename={(name) => {
                      onRename(label.id, name);
                    }}
                    onRecolor={(color) => {
                      onRecolor(label.id, color);
                    }}
                    onDelete={() => {
                      deletedAt.current = { id: label.id, index };
                      onDelete(label.id);
                    }}
                  />
                ))}
              </ul>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
