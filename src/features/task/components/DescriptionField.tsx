import { useId, useState } from "react";
import { FieldError } from "../../../components/FieldError";
import { storable, UNSAVABLE_TEXT } from "../../../lib/storable";

interface DescriptionFieldProps {
  description: string | null;
  /** On blur, only when changed. Empty or whitespace-only becomes null. */
  onCommit: (text: string | null) => void;
}

/**
 * A multi-line description that grows with its text and saves when it loses focus. Text the
 * database cannot store stays in the field, unsent, with the reason under it.
 */
export function DescriptionField({ description, onCommit }: DescriptionFieldProps) {
  const [outside, setOutside] = useState(description);
  const [baseline, setBaseline] = useState(description);
  const [draft, setDraft] = useState(description ?? "");
  const [unsavable, setUnsavable] = useState(false);
  const errorId = useId();

  if (description !== outside) {
    setOutside(description);
    setBaseline(description);
    if (draft === (baseline ?? "")) setDraft(description ?? "");
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex flex-col gap-1.5">
        <span className="text-meta font-(--weight-semibold) text-fg-2">Description</span>
        <textarea
          value={draft}
          rows={4}
          placeholder="Add context or acceptance criteria"
          aria-invalid={unsavable ? true : undefined}
          aria-describedby={unsavable ? errorId : undefined}
          onChange={(event) => {
            setDraft(event.target.value);
            setUnsavable(false);
          }}
          onBlur={() => {
            const next = draft.trim() === "" ? null : draft;
            if (next === baseline) return;
            if (next !== null && !storable(next)) {
              setUnsavable(true);
              return;
            }
            setBaseline(next);
            onCommit(next);
          }}
          className="resize-none rounded-(--radius-field) border border-transparent min-h-(--description-min-height) bg-(--well-description) px-3 py-2.5 font-[inherit] text-body leading-(--leading-description) text-(--text-description) [field-sizing:content] placeholder:text-fg-3 hover:bg-(--control-fill) outline-offset-(--focus-ring-offset) focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-(--focus-ring-color) focus-visible:outline-solid"
        />
      </label>
      <FieldError id={errorId} message={unsavable ? UNSAVABLE_TEXT : null} />
    </div>
  );
}
