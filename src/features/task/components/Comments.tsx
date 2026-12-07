import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { BUTTON_PRIMARY, FIELD_ERROR } from "../../../components/fields";
import { Timestamp } from "../../../components/Timestamp";
import { useNow } from "../../../components/useNow";
import { checkName } from "../../../lib/names";
import { COMMENT_MAX, type Comment } from "../types";

/** The count appears this close to the limit. */
const COUNT_FROM = COMMENT_MAX - 100;

interface CommentListProps {
  comments: readonly Comment[];
  /** Fixed in tests; otherwise the clock, refreshed each minute. */
  now?: Date;
}

const byTime = (a: Comment, b: Comment) =>
  a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;

/** Comments oldest first. Bodies are plain text with their line breaks, never markup or links. */
export function CommentList({ comments, now }: CommentListProps) {
  const clock = useNow();
  const headingId = useId();
  const sorted = useMemo(() => [...comments].sort(byTime), [comments]);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="m-0 text-meta font-(--weight-semibold) text-fg-2">
        Comments
      </h3>
      {sorted.length === 0 ? (
        <p className="m-0 text-meta text-fg-3">No comments yet.</p>
      ) : (
        <ul aria-label="Comments" className="m-0 flex list-none flex-col gap-2 p-0">
          {sorted.map((comment) => (
            <li
              key={comment.id}
              className="flex flex-col gap-1 rounded-control bg-well px-3 py-2.5 shadow-(--well-ring)"
            >
              <Timestamp iso={comment.created_at} now={now ?? clock} />
              <p
                data-body
                className="m-0 text-body leading-(--leading-description) whitespace-pre-wrap text-fg-1 [overflow-wrap:anywhere]"
              >
                {comment.body}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export type Platform = "mac" | "other";

function detectPlatform(): Platform {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const name = nav.userAgentData?.platform ?? navigator.platform;
  return /mac|iphone|ipad|ipod/i.test(name) ? "mac" : "other";
}

interface CommentComposerProps {
  onSend: (body: string) => void;
  /** Which shortcut to name; read from the browser when not given. */
  platform?: Platform;
}

/**
 * The comment field pinned to the drawer's bottom. Cmd or Ctrl + Enter sends, Enter makes a new
 * line. Whitespace never sends; past the limit the text stays and the field says why.
 */
export function CommentComposer({ onSend, platform }: CommentComposerProps) {
  const [draft, setDraft] = useState("");
  const [shownPlatform] = useState(() => platform ?? detectPlatform());
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const errorId = useId();
  const length = Array.from(draft).length;
  const over = length > COMMENT_MAX;
  const empty = draft.trim() === "";

  function send() {
    const checked = checkName(draft, COMMENT_MAX);
    if (!checked.ok) return;
    onSend(checked.name);
    setDraft("");
    fieldRef.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    send();
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <label className="flex flex-col">
        <span className="sr-only">Comment</span>
        <textarea
          ref={fieldRef}
          value={draft}
          rows={2}
          placeholder="Write a comment"
          aria-invalid={over ? true : undefined}
          aria-describedby={over ? `${errorId} ${hintId}` : hintId}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onKeyDown={onKeyDown}
          className="max-h-40 resize-none rounded-(--radius-field) border border-transparent bg-well px-3 py-2 font-[inherit] text-body leading-(--leading-description) text-fg-1 [field-sizing:content] placeholder:text-fg-3 hover:bg-(--control-fill) focus:border-(--accent-tint-ring) focus:outline-none aria-invalid:border-danger"
        />
      </label>
      {over && (
        <p id={errorId} className={FIELD_ERROR}>
          Use {COMMENT_MAX} characters or fewer.
        </p>
      )}
      <div className="flex items-center gap-2 text-meta text-fg-3">
        <span id={hintId}>
          {shownPlatform === "mac" ? "⌘ Enter to send" : "Ctrl Enter to send"}
        </span>
        {length >= COUNT_FROM && (
          <span className={`ml-auto font-mono ${over ? "text-danger" : ""}`}>
            {length}/{COMMENT_MAX}
          </span>
        )}
        <button
          type="submit"
          disabled={empty || over}
          className={`${BUTTON_PRIMARY} ${length >= COUNT_FROM ? "" : "ml-auto"}`}
        >
          Send
        </button>
      </div>
    </form>
  );
}
