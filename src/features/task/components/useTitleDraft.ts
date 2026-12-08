import { useState } from "react";
import { storable, UNSAVABLE_TEXT } from "../../../lib/storable";

/** The longest title the database accepts. */
export const TITLE_MAX = 200;
/** The character count appears from here on, so the limit never comes as a surprise. */
export const TITLE_COUNT_FROM = 180;

export const EMPTY_TITLE_MESSAGE = "A task needs a title. The previous title is back.";

/**
 * The title being edited, against the last known saved title. A new title from outside is
 * taken over only while the field holds no unsaved edit.
 */
export function useTitleDraft(title: string, onCommit: (title: string) => void) {
  const [outside, setOutside] = useState(title);
  const [baseline, setBaseline] = useState(title);
  const [draft, setDraft] = useState(title);
  const [message, setMessage] = useState("");

  if (title !== outside) {
    setOutside(title);
    setBaseline(title);
    if (draft === baseline) setDraft(title);
  }

  return {
    draft,
    message,
    dirty: draft !== baseline,
    change(value: string) {
      setDraft(value.slice(0, TITLE_MAX));
      setMessage("");
    },
    /**
     * Commits a changed, non-empty title once; an empty one is put back with a reason. One the
     * database cannot store is kept, unsent, with a reason, for the person to fix.
     */
    commit() {
      const trimmed = draft.trim();
      if (trimmed === "") {
        setDraft(baseline);
        setMessage(EMPTY_TITLE_MESSAGE);
        return;
      }
      if (trimmed === baseline) {
        setDraft(baseline);
        return;
      }
      if (!storable(trimmed)) {
        setMessage(UNSAVABLE_TEXT);
        return;
      }
      setBaseline(trimmed);
      setDraft(trimmed);
      onCommit(trimmed);
    },
    restore() {
      setDraft(baseline);
      setMessage("");
    },
  };
}
