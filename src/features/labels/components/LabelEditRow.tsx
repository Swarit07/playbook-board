import { useEffect, useId, useRef, useState } from "react";
import { ColorChoice } from "../../../components/ColorChoice";
import { BUTTON_SECONDARY } from "../../../components/fields";
import { IconButton } from "../../../components/IconButton";
import { InlineRename } from "../../../components/InlineRename";
import { PencilIcon, TrashIcon } from "../../../components/icons";
import { SWATCH_CLASS } from "../../../components/swatches";
import { COLOR_NAMES, toLabelColor, type LabelColor } from "../../../lib/colors";
import { LABEL_NAME_MAX } from "../../../lib/names";
import type { Label } from "../types";
import { LabelTag } from "./LabelTag";

interface LabelEditRowProps {
  label: Label;
  /** Returns an error for a name another label already has. */
  validateName: (name: string) => string | null;
  onRename: (name: string) => void;
  onRecolor: (color: LabelColor) => void;
  onDelete: () => void;
}

type Mode = "view" | "rename" | "color" | "delete";

/**
 * One label with Rename (in place), Color (the six, named) and Delete, which asks once because
 * the label comes off every task. Focus returns to the button that opened each form.
 */
export function LabelEditRow({
  label,
  validateName,
  onRename,
  onRecolor,
  onDelete,
}: LabelEditRowProps) {
  const [mode, setMode] = useState<Mode>("view");
  const returnTo = useRef<"rename" | "delete" | null>(null);
  const renameRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const colorLabelId = useId();
  const color = toLabelColor(label.color);

  useEffect(() => {
    if (mode === "delete") confirmRef.current?.focus();
    if (mode !== "view" || !returnTo.current) return;
    (returnTo.current === "rename" ? renameRef : deleteRef).current?.focus();
    returnTo.current = null;
  }, [mode]);

  const close = (to: "rename" | "delete" | null) => {
    returnTo.current = to;
    setMode("view");
  };

  if (mode === "rename") {
    return (
      <li className="flex items-start gap-2 py-1">
        <InlineRename
          name={label.name}
          max={LABEL_NAME_MAX}
          validate={validateName}
          onSave={onRename}
          onDone={() => {
            close("rename");
          }}
        />
      </li>
    );
  }

  if (mode === "delete") {
    return (
      <li className="flex flex-col gap-1.5 py-1" data-label-id={label.id}>
        <p className="m-0 text-control text-fg-1">Delete {label.name}? It comes off every task.</p>
        <div className="flex gap-1.5">
          <button
            ref={confirmRef}
            type="button"
            data-confirm-delete
            className={`${BUTTON_SECONDARY} text-danger`}
            onClick={onDelete}
          >
            Delete label
          </button>
          <button
            type="button"
            className={BUTTON_SECONDARY}
            onClick={() => {
              close("delete");
            }}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.stopPropagation();
              event.nativeEvent.stopImmediatePropagation();
              close("delete");
            }}
          >
            Keep it
          </button>
        </div>
      </li>
    );
  }

  return (
    <li className="flex flex-col gap-1.5 py-0.5" data-label-id={label.id}>
      <div className="flex min-h-(--control-height) items-center gap-1">
        <span className="flex min-w-0 flex-1">
          <LabelTag label={label} />
        </span>
        <IconButton
          ref={renameRef}
          label={`Rename ${label.name}`}
          className="bg-transparent text-fg-2"
          onClick={() => {
            setMode("rename");
          }}
        >
          <PencilIcon />
        </IconButton>
        <IconButton
          label={`Color for ${label.name}: ${COLOR_NAMES[color]}`}
          aria-expanded={mode === "color"}
          className="bg-transparent"
          onClick={() => {
            setMode(mode === "color" ? "view" : "color");
          }}
        >
          <span className={`size-3 rounded-full ${SWATCH_CLASS[color]}`} />
        </IconButton>
        <IconButton
          ref={deleteRef}
          label={`Delete ${label.name}`}
          data-delete
          className="bg-transparent text-fg-2"
          onClick={() => {
            setMode("delete");
          }}
        >
          <TrashIcon />
        </IconButton>
      </div>
      {mode === "color" && (
        <div className="flex flex-col gap-1 pb-1">
          <span id={colorLabelId} className="sr-only">
            Color for {label.name}
          </span>
          <ColorChoice
            value={color}
            labelledBy={colorLabelId}
            onChange={(next) => {
              if (next !== color) onRecolor(next);
            }}
          />
        </div>
      )}
    </li>
  );
}
