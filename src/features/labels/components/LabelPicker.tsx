import { MultiPicker } from "../../../components/MultiPicker";
import { LABEL_NAME_MAX } from "../../../lib/names";
import type { Label } from "../types";
import { LabelEditor, type LabelEdits } from "./LabelEditor";
import { LabelTag } from "./LabelTag";

interface LabelPickerProps extends LabelEdits {
  labels: readonly Label[];
  selectedIds: readonly string[];
  onChange: (ids: string[]) => void;
  onCreate: (name: string) => void;
  /** Set while the labels cannot be used yet: the picker and Edit labels are disabled. */
  status?: "loading" | "unavailable";
}

/** The task's labels: tags on the trigger, a searchable list in the popup, and Edit labels. */
export function LabelPicker({
  labels,
  selectedIds,
  onChange,
  onCreate,
  status,
  ...edits
}: LabelPickerProps) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      <MultiPicker
        {...(status ? { status } : {})}
        label="Labels"
        entries={labels}
        selectedIds={selectedIds}
        onChange={onChange}
        onCreate={onCreate}
        maxName={LABEL_NAME_MAX}
        emptyText="No labels yet. Type a name to create one."
        searchPlaceholder="Find or create a label"
        renderValue={(chosen) => chosen.map((label) => <LabelTag key={label.id} label={label} />)}
        renderEntry={(label) => <LabelTag label={label} />}
      />
      <LabelEditor labels={labels} {...(status ? { status } : {})} {...edits} />
    </div>
  );
}
