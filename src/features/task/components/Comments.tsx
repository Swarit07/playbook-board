import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { FieldError } from "../../../components/FieldError";
import { BUTTON_PRIMARY, BUTTON_SECONDARY } from "../../../components/fields";
import { Timestamp } from "../../../components/Timestamp";
import { useNow } from "../../../components/useNow";
import { checkName } from "../../../lib/names";
import { UNSAVABLE_TEXT, type TextWriteResult } from "../data/schemas";
import { COMMENT_MAX, type Comment } from "../types";
import { isLoaded, type SectionLoad } from "./sectionLoad";
import { SectionState } from "./SectionState";

/** The count appears this close to the limit. */
const COUNT_FROM = COMMENT_MAX - 100;

interface CommentListProps {
  comments: readonly Comment[];
  /** Whether the comments have loaded; without it they count as loaded. */
  load?: SectionLoad;
  /** Fixed in tests; otherwise the clock, refreshed each minute. */
  now?: Date;
}

const byTime = (a: Comment, b: Comment) =>
  a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;

/** Comments oldest first. Bodies are plain text with their line breaks, never markup or links. */
export function CommentList({ comments, load, now }: CommentListProps) {
  const clock = useNow();
  const headingId = useId();
  const sorted = useMemo(() => [...comments].sort(byTime), [comments]);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="m-0 text-meta font-(--weight-semibold) text-fg-2">
        Comments
      </h3>
      {!isLoaded(load) && load ? (
        <SectionState load={load} what="comments" />
      ) : sorted.length === 0 ? (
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

/** A comment whose send failed: its text, kept until it is sent again or let go. */
export interface FailedComment {
  body: string;
  onRetry: () => void;
  onDiscard: () => void;
}

interface CommentComposerProps {
  /** Sends; "unsavable" keeps the text and says why at the field. */
  onSend: (body: string) => TextWriteResult | undefined;
  /** While the comments cannot be sent to, such as before they load. */
  disabled?: boolean;
  /**
   * A comment that failed to send, shown on its own above the field with Retry and Discard, so
   * whatever is being typed now is never replaced. Shown even while the field is disabled.
   */
  failed?: FailedComment | null;
  /** Which shortcut to name; read from the browser when not given. */
  platform?: Platform;
}

/**
 * The comment field pinned to the drawer's bottom. Cmd or Ctrl + Enter sends, Enter makes a new
 * line. Whitespace never sends; past the limit the text stays and the field says why.
 */
export function CommentComposer({
  onSend,
  disabled = false,
  failed = null,
  platform,
}: CommentComposerProps) {
  const [draft, setDraft] = useState("");
  const [unsavable, setUnsavable] = useState(false);
  const failedId = useId();
  const [shownPlatform] = useState(() => platform ?? detectPlatform());
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const errorId = useId();
  const length = Array.from(draft).length;
  const over = length > COMMENT_MAX;
  const empty = draft.trim() === "";

  function send() {
    const checked = checkName(draft, COMMENT_MAX);
    if (!checked.ok && checked.error === UNSAVABLE_TEXT) setUnsavable(true);
    if (!checked.ok || disabled) return;
    const result = onSend(checked.name);
    if (result === "unsavable") {
      setUnsavable(true);
      return;
    }
    // Refused (the comments are not there to add to): the text stays to send once they are.
    if (result === "refused") return;
    setDraft("");
    fieldRef.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    send();
  }

  const invalid = over || unsavable;
  return (
    <form
      noValidate
      aria-describedby={failed ? failedId : undefined}
      className="flex flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      {failed && (
        <div
          id={failedId}
          role="alert"
          className="flex flex-col gap-1.5 rounded-control bg-well px-3 py-2 text-meta text-fg-2 shadow-(--well-ring)"
        >
          <p className="m-0 font-(--weight-semibold) text-danger">This comment was not sent.</p>
          <p
            data-failed-body
            className="m-0 line-clamp-3 text-body whitespace-pre-wrap text-fg-1 [overflow-wrap:anywhere]"
          >
            {failed.body}
          </p>
          <div className="flex gap-2">
            <button type="button" className={BUTTON_PRIMARY} onClick={failed.onRetry}>
              Retry
            </button>
            <button type="button" className={BUTTON_SECONDARY} onClick={failed.onDiscard}>
              Discard
            </button>
          </div>
        </div>
      )}
      <label className="touch-target flex flex-col">
        <span className="sr-only">Comment</span>
        <textarea
          ref={fieldRef}
          value={draft}
          rows={2}
          placeholder="Write a comment"
          disabled={disabled}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid ? `${errorId} ${hintId}` : hintId}
          onChange={(event) => {
            setDraft(event.target.value);
            setUnsavable(false);
          }}
          onKeyDown={onKeyDown}
          className="max-h-40 resize-none rounded-(--radius-field) border border-transparent bg-well px-3 py-2 font-[inherit] text-body leading-(--leading-description) text-fg-1 [field-sizing:content] placeholder:text-fg-3 hover:bg-(--control-fill) outline-offset-(--focus-ring-offset) focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-(--focus-ring-color) focus-visible:outline-solid aria-invalid:border-danger"
        />
      </label>
      <FieldError
        id={errorId}
        message={
          over
            ? `Use ${String(COMMENT_MAX)} characters or fewer.`
            : unsavable
              ? UNSAVABLE_TEXT
              : null
        }
      />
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
          disabled={empty || invalid || disabled}
          className={`${BUTTON_PRIMARY} ${length >= COUNT_FROM ? "" : "ml-auto"}`}
        >
          Send
        </button>
      </div>
    </form>
  );
}
