import { useId, useRef, useState } from "react";
import { ColorChoice } from "../../../components/ColorChoice";
import { BUTTON_PRIMARY, FIELD_ERROR, FIELD_LABEL, TEXT_FIELD } from "../../../components/fields";
import type { LabelColor } from "../../../lib/colors";
import { checkName, MEMBER_NAME_MAX } from "../../../lib/names";

interface AddMemberFormProps {
  onAdd: (member: { name: string; color: LabelColor }) => void;
  nameRef: React.RefObject<HTMLInputElement | null>;
}

/** Name and color for a new member. An error is tied to the name and nothing is cleared. */
export function AddMemberForm({ onAdd, nameRef }: AddMemberFormProps) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<LabelColor>("blue");
  const [error, setError] = useState<string | null>(null);
  const colorLabelId = useId();
  const errorId = useId();
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form
      ref={formRef}
      noValidate
      aria-label="Add a team member"
      className="flex flex-col gap-2.5 pointer-coarse:gap-4.5"
      onSubmit={(event) => {
        event.preventDefault();
        const checked = checkName(name, MEMBER_NAME_MAX);
        if (!checked.ok) {
          setError(checked.error);
          nameRef.current?.focus();
          return;
        }
        onAdd({ name: checked.name, color });
        setName("");
        setError(null);
      }}
    >
      <label className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>Name</span>
        <input
          ref={nameRef}
          type="text"
          autoComplete="off"
          value={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            setName(event.target.value);
          }}
          className={TEXT_FIELD}
        />
      </label>
      {error && (
        <p id={errorId} className={FIELD_ERROR}>
          {error}
        </p>
      )}
      <div className="flex flex-col gap-1">
        <span id={colorLabelId} className={FIELD_LABEL}>
          Color
        </span>
        <ColorChoice value={color} onChange={setColor} labelledBy={colorLabelId} />
      </div>
      <button type="submit" className={`${BUTTON_PRIMARY} self-start`}>
        Add member
      </button>
    </form>
  );
}
