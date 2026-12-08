import { Dialog } from "@base-ui/react/dialog";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { FieldAnnouncer } from "../../../components/FieldError";
import { CloseIcon, TrashIcon } from "../../../components/icons";
import { IconButton } from "../../../components/IconButton";
import { focusIsInAnotherDialog } from "../../../components/layerFocus";
import type { LabelColor } from "../../../lib/colors";
import { UNSAVABLE_TEXT } from "../../../lib/storable";
import { STATUSES } from "../../board/components/statuses";
import { TaskKey } from "../../board/components/TaskKey";
import type { Task, TaskStatus } from "../../board/data/types";
import { LabelPicker } from "../../labels/components/LabelPicker";
import type { Label } from "../../labels/types";
import type { Member } from "../../team/types";
import type { TextWriteResult } from "../data/schemas";
import type { ActivityRow, Comment, Subtask } from "../types";
import { Activity } from "./Activity";
import { AssigneePicker } from "./AssigneePicker";
import { CommentComposer, CommentList, type FailedComment } from "./Comments";
import { isLoaded, type SectionLoad } from "./sectionLoad";
import { DescriptionField } from "./DescriptionField";
import { DueDateField } from "./DueDateField";
import { PriorityControl, type Priority } from "./PriorityControl";
import { StatusMenu } from "./StatusMenu";
import { Subtasks } from "./Subtasks";
import "../../../components/surfaces.css";
import { TITLE_COUNT_FROM, TITLE_MAX, useTitleDraft } from "./useTitleDraft";

export type SaveStatus = "idle" | "saving" | "saved";

interface TaskDrawerProps {
  /** The open task; null closes the drawer. */
  task: Task | null;
  /** Right after create: the title opens focused with its text selected. */
  selectTitleOnOpen: boolean;
  /** Close button, Escape, or a press outside. */
  onClose: () => void;
  /** A changed title of 1 to 200 characters, trimmed, on blur or Enter. */
  onTitleCommit: (title: string) => void;
  /** Drives the quiet "Saved" next to the title. */
  status: SaveStatus;
  onStatusChange: (status: TaskStatus) => void;
  onPriorityChange: (priority: Priority) => void;
  /** "YYYY-MM-DD", or null to clear. A calendar date, no time zone. */
  onDueDateChange: (date: string | null) => void;
  /** On blur, only when changed; empty becomes null. */
  onDescriptionCommit: (text: string | null) => void;
  /** The Delete button. No confirmation: the page undoes it from a toast (D19). */
  onDelete: () => void;
  /**
   * A failed save from this drawer, shown in the status area as an alert: fixed copy, and Retry
   * when retrying can help.
   */
  saveError?: { message: string; onRetry?: () => void } | null;
  /**
   * Where focus goes once the drawer has closed, asked when the close ends; by default, the
   * control that opened it. Not used when focus is by then in another open dialog.
   */
  finalFocus?: () => HTMLElement | null;
  /** The whole team, for the assignee picker. */
  members?: readonly Member[];
  assigneeIds?: readonly string[];
  /** The task's new assignee ids. Without it the Assignees row is not shown. */
  onAssigneesChange?: (ids: string[]) => void;
  /** A new member from the picker's search; the page also assigns them to this task. */
  onCreateMember?: (name: string) => void;
  /** Every label, for the label picker. */
  labels?: readonly Label[];
  labelIds?: readonly string[];
  /** The task's new label ids. Without it the Labels row is not shown. */
  onLabelsChange?: (ids: string[]) => void;
  /** A new label from the picker's search; the page also adds it to this task. */
  onCreateLabel?: (name: string) => void;
  onRenameLabel?: (id: string, name: string) => void;
  onRecolorLabel?: (id: string, color: LabelColor) => void;
  /** Deletes the label everywhere; the picker has already asked. */
  onDeleteLabel?: (id: string) => void;
  /** Set while the team and labels cannot be used: both pickers are disabled and say why. */
  peopleStatus?: "loading" | "unavailable";
  /** The task's subtasks. Without it the Subtasks section is not shown. */
  subtasks?: readonly Subtask[];
  /** Whether the subtasks have loaded. */
  subtasksLoad?: SectionLoad;
  /** Adds one; "unsavable" keeps the text and says why at the field. */
  onSubtaskAdd?: (title: string) => TextWriteResult | undefined;
  /** Whether a title can be saved, checked before a rename; returns the error to show. */
  checkSubtaskTitle?: (title: string) => string | null;
  onSubtaskToggle?: (id: string, done: boolean) => void;
  onSubtaskRename?: (id: string, title: string) => void;
  onSubtaskRemove?: (id: string) => void;
  /** A position strictly between the subtask's new neighbors. */
  onSubtaskMove?: (id: string, position: number) => void;
  /** The task's comments. Without it neither the comments nor the composer are shown. */
  comments?: readonly Comment[];
  /** Whether the comments have loaded; the composer sends only once they have. */
  commentsLoad?: SectionLoad;
  /** Sends; "unsavable" keeps the text and says why at the field. */
  onCommentSend?: (body: string) => TextWriteResult | undefined;
  /** A comment that failed to send, kept with Retry and Discard at the composer. */
  failedComment?: FailedComment | null;
  /** The task's history. Without it the Activity section is not shown. */
  activity?: readonly ActivityRow[];
  /** Whether the history has loaded. */
  activityLoad?: SectionLoad;
}

const none: readonly never[] = [];
const ignore = () => undefined;

/**
 * The task drawer: a floating panel on the right with a sticky header (key, then room for
 * status, Delete and Close) and the editable title. Later sections go in the scroll area.
 */
export function TaskDrawer({ task, onClose, ...props }: TaskDrawerProps) {
  const { finalFocus } = props;
  // The last open task stays rendered while the drawer animates out.
  const [shown, setShown] = useState(task);
  if (task && task !== shown) setShown(task);
  /** Set by the open panel: undoes an unsaved title edit, and says whether it did. */
  const escapeRef = useRef<(() => boolean) | null>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  return (
    <Dialog.Root
      open={task !== null}
      // Focus stays in the drawer until it closes, but the board behind it still scrolls
      // and takes clicks. Fully non-modal would close the drawer whenever focus left it.
      modal="trap-focus"
      onOpenChange={(open, details) => {
        if (open) return;
        // A press in another dialog over the drawer, such as the command menu, is that dialog's.
        if (details.reason === "outside-press" && inOtherDialog(details.event.target)) {
          details.cancel();
          return;
        }
        // The first Escape on an edited title puts the title back; the next one closes.
        if (details.reason === "escape-key" && escapeRef.current?.()) {
          details.cancel();
          return;
        }
        onClose();
      }}
      onOpenChangeComplete={(open) => {
        if (open) return;
        // Decided when the close ends, not when it starts: by then Undo may have brought a card
        // back, or another dialog may have opened and taken focus, which it keeps.
        if (finalFocus && !focusIsInAnotherDialog(popupRef.current)) finalFocus()?.focus();
        setShown(null);
      }}
    >
      {shown && (
        <DrawerPanel
          key={shown.id}
          task={shown}
          escapeRef={escapeRef}
          popupRef={popupRef}
          {...props}
        />
      )}
    </Dialog.Root>
  );
}

function DrawerPanel({
  task,
  escapeRef,
  popupRef,
  selectTitleOnOpen,
  onTitleCommit,
  status,
  onStatusChange,
  onPriorityChange,
  onDueDateChange,
  onDescriptionCommit,
  onDelete,
  finalFocus,
  saveError = null,
  members = none,
  assigneeIds = none,
  onAssigneesChange,
  onCreateMember = ignore,
  labels = none,
  labelIds = none,
  onLabelsChange,
  onCreateLabel = ignore,
  onRenameLabel = ignore,
  onRecolorLabel = ignore,
  onDeleteLabel = ignore,
  peopleStatus,
  subtasks,
  subtasksLoad,
  onSubtaskAdd = ignore,
  checkSubtaskTitle,
  onSubtaskToggle = ignore,
  onSubtaskRename = ignore,
  onSubtaskRemove = ignore,
  onSubtaskMove = ignore,
  comments,
  commentsLoad,
  onCommentSend = ignore,
  failedComment = null,
  activity,
  activityLoad,
}: Omit<TaskDrawerProps, "onClose"> & {
  task: Task;
  escapeRef: RefObject<(() => boolean) | null>;
  popupRef: RefObject<HTMLDivElement | null>;
}) {
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const messageId = useId();
  const priorityLabelId = useId();
  const statusName = (STATUSES.find((info) => info.id === task.status) ?? STATUSES[0])?.name;
  const title = useTitleDraft(task.title, onTitleCommit);

  useEffect(() => {
    escapeRef.current = () => {
      if (!title.dirty) return false;
      title.restore();
      return true;
    };
  });

  return (
    <Dialog.Portal>
      <Dialog.Popup
        ref={popupRef}
        // With a final focus given, the drawer moves focus itself once its close ends.
        finalFocus={finalFocus ? false : undefined}
        initialFocus={() => {
          const field = titleRef.current;
          if (field && selectTitleOnOpen) {
            field.focus();
            field.select();
          }
          return field;
        }}
        className={[
          "surface-float [--float:var(--drawer-surface)] fixed top-(--drawer-top) right-(--drawer-inset) bottom-(--drawer-inset) z-40 flex w-[min(var(--drawer-width),calc(100%_-_2_*_var(--drawer-inset-phone)))] flex-col overflow-hidden rounded-float text-fg-1",
          "transition-[opacity,translate] duration-(--duration-drawer) ease-out",
          "data-ending-style:translate-x-(--slide-drawer) data-ending-style:opacity-0 data-starting-style:translate-x-(--slide-drawer) data-starting-style:opacity-0",
        ].join(" ")}
      >
        <Dialog.Title className="sr-only">{task.title}</Dialog.Title>

        <header className="flex h-(--drawer-header-height) flex-none items-center gap-1.5 bg-(--drawer-header) pr-2 pl-4.5 shadow-(--header-edge)">
          <TaskKey number={task.number} className="text-meta text-fg-2" />
          {/* For the eye: the Status menu below already says it. */}
          <span aria-hidden="true" className="text-meta text-fg-3">
            · {statusName}
          </span>
          <div data-slot="actions" className="ml-auto flex items-center gap-0.5">
            <IconButton
              label="Delete task"
              onClick={onDelete}
              className="size-7.5 bg-transparent text-fg-2"
            >
              <TrashIcon />
            </IconButton>
          </div>
          <Dialog.Close
            render={
              <IconButton label="Close task" className="size-7.5 bg-transparent text-fg-1">
                <CloseIcon />
              </IconButton>
            }
          />
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-4.5 overflow-y-auto px-4.5 pt-3.5 pb-6">
          <div className="flex flex-col gap-1">
            <label className="touch-target flex flex-col">
              <span className="sr-only">Title</span>
              <textarea
                ref={titleRef}
                value={title.draft}
                rows={2}
                maxLength={TITLE_MAX}
                aria-describedby={title.message ? messageId : undefined}
                aria-invalid={title.message === UNSAVABLE_TEXT ? true : undefined}
                onChange={(event) => {
                  title.change(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  title.commit();
                }}
                onBlur={() => {
                  title.commit();
                }}
                className="-mx-2 min-h-(--drawer-title-min-height) resize-none rounded-control border border-transparent bg-transparent px-2 py-1 font-[inherit] text-(length:--text-drawer-title) leading-(--leading-drawer-title) font-(--weight-semibold) tracking-(--tracking-drawer-title) text-fg-1 [field-sizing:content] hover:bg-(--control-fill) focus:bg-(--control-fill)"
              />
            </label>
            <div className="flex min-h-5 items-center gap-2 text-meta text-fg-3">
              <p id={messageId} className="m-0 text-fg-2">
                {title.message}
              </p>
              <FieldAnnouncer message={title.message || null} />
              <p
                data-testid="drawer-save-status"
                role="status"
                aria-live="polite"
                className="m-0 ml-auto"
              >
                {status === "saving" ? "Saving…" : status === "saved" ? "Saved" : ""}
              </p>
              {title.draft.length >= TITLE_COUNT_FROM && (
                <span className="font-mono">
                  {title.draft.length}/{TITLE_MAX}
                </span>
              )}
            </div>
            {saveError && (
              <div role="alert" className="flex items-center gap-2 text-meta text-(--danger)">
                <span className="min-w-0">{saveError.message}</span>
                {saveError.onRetry && (
                  <button
                    type="button"
                    onClick={saveError.onRetry}
                    className="control h-(--control-height-sm) shrink-0 cursor-pointer rounded-control border-0 bg-accent px-3 font-(--weight-semibold) text-accent-ink"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}
          </div>
          {/* The task's sections, in reading order: properties, description, then subtasks, comments and activity. */}
          <div data-slot="sections" className="flex flex-col gap-4.5">
            <div className="grid grid-cols-[var(--property-label-width)_minmax(0,1fr)] items-center gap-x-2 gap-y-1 rounded-well pointer-coarse:gap-y-4 bg-well px-2.5 py-2 text-control shadow-(--well-shadow)">
              <span aria-hidden="true" className="text-fg-2">
                Status
              </span>
              <div data-slot="status" className="flex justify-self-start">
                <StatusMenu status={task.status} onChange={onStatusChange} />
              </div>
              <span id={priorityLabelId} className="text-fg-2">
                Priority
              </span>
              <PriorityControl
                priority={task.priority}
                labelledBy={priorityLabelId}
                onChange={onPriorityChange}
              />
              <span aria-hidden="true" className="text-fg-2">
                Due
              </span>
              <DueDateField
                dueDate={task.due_date}
                done={task.status === "done"}
                onChange={onDueDateChange}
              />
              {onAssigneesChange && (
                <>
                  <span aria-hidden="true" className="text-fg-2">
                    Assignees
                  </span>
                  <AssigneePicker
                    members={members}
                    selectedIds={assigneeIds}
                    onChange={onAssigneesChange}
                    onCreate={onCreateMember}
                    {...(peopleStatus ? { status: peopleStatus } : {})}
                  />
                </>
              )}
              {onLabelsChange && (
                <>
                  <span aria-hidden="true" className="text-fg-2">
                    Labels
                  </span>
                  <LabelPicker
                    labels={labels}
                    selectedIds={labelIds}
                    onChange={onLabelsChange}
                    onCreate={onCreateLabel}
                    onRename={onRenameLabel}
                    onRecolor={onRecolorLabel}
                    onDelete={onDeleteLabel}
                    {...(peopleStatus ? { status: peopleStatus } : {})}
                  />
                </>
              )}
            </div>
            <DescriptionField description={task.description} onCommit={onDescriptionCommit} />
            {subtasks && (
              <Subtasks
                subtasks={subtasks}
                {...(subtasksLoad ? { load: subtasksLoad } : {})}
                {...(checkSubtaskTitle ? { checkTitle: checkSubtaskTitle } : {})}
                onAdd={onSubtaskAdd}
                onToggle={onSubtaskToggle}
                onRename={onSubtaskRename}
                onRemove={onSubtaskRemove}
                onMove={onSubtaskMove}
              />
            )}
            {comments && (
              <CommentList comments={comments} {...(commentsLoad ? { load: commentsLoad } : {})} />
            )}
            {activity && (
              <Activity
                activity={activity}
                isPending={activityLoad?.isPending ?? false}
                error={activityLoad?.error ?? null}
                onRetry={activityLoad?.onRetry ?? ignore}
              />
            )}
          </div>
        </div>
        {comments && (
          <div
            data-slot="composer"
            className="flex-none bg-(--drawer-header) px-4.5 pt-2.5 pb-3.5 shadow-(--composer-edge)"
          >
            <CommentComposer
              onSend={onCommentSend}
              disabled={!isLoaded(commentsLoad)}
              failed={failedComment}
            />
          </div>
        )}
      </Dialog.Popup>
    </Dialog.Portal>
  );
}

/** Whether a press landed inside a dialog other than the drawer, which is never "outside" itself. */
function inOtherDialog(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[role="dialog"]') !== null;
}
