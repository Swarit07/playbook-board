import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { checkName } from "../lib/names";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, FIELD_ERROR, FIELD_LABEL, TEXT_FIELD } from "./fields";

interface InlineRenameProps {
  /** The name as saved. */
  name: string;
  max: number;
  /** Called with the trimmed name, only when it changed. */
  onSave: (name: string) => void;
  /** Called once the form is finished: saved, unchanged, or cancelled. */
  onDone: () => void;
  /** A further check on a trimmed name, such as a duplicate; returns the error to show. */
  validate?: (name: string) => string | null;
}

/**
 * A rename form in place of a name: focused and selected on open, Enter saves, Escape cancels.
 * An error is tied to the field and nothing typed is cleared.
 */
export function InlineRename({ name, max, onSave, onDone, validate }: InlineRenameProps) {
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();

  useEffect(() => {
    inputRef.current?.select();
  }, []);

  function save() {
    const checked = checkName(draft, max);
    const problem = checked.ok
      ? checked.name === name
        ? null
        : validate?.(checked.name)
      : checked.error;
    if (problem) {
      setError(problem);
      inputRef.current?.focus();
      return;
    }
    if (checked.ok && checked.name !== name) onSave(checked.name);
    onDone();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Escape") return;
    // Only this form closes, not a popover or drawer around it.
    event.preventDefault();
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    onDone();
  }

  return (
    <form
      noValidate
      className="flex min-w-0 flex-1 flex-col gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label className="flex min-w-0 flex-col gap-1">
        <span className={FIELD_LABEL}>
          Rename <span className="sr-only">{name}</span>
        </span>
        <input
          ref={inputRef}
          type="text"
          autoFocus
          autoComplete="off"
          value={draft}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onKeyDown={onKeyDown}
          className={TEXT_FIELD}
        />
      </label>
      {error && (
        <p id={errorId} className={FIELD_ERROR}>
          {error}
        </p>
      )}
      <div className="flex gap-1.5">
        <button type="submit" className={BUTTON_PRIMARY}>
          Save
        </button>
        <button type="button" className={BUTTON_SECONDARY} onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
