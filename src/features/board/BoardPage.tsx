import { useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { useLocation } from "react-router";
import { PlusIcon } from "../../components/icons";
import { OfflineBanner } from "../../components/OfflineBanner";
import { todayLocal } from "../../lib/dates";
import { isFiltering, matchesFilters, NO_FILTERS, type QuickFilter } from "../../lib/filters";
import { sortByPosition, positionBetween } from "../../lib/position";
import { boardSummary } from "../../lib/summary";
import { DueAheadPane } from "../summary/components/DueAheadPane";
import { NextUpTable } from "../summary/components/NextUpTable";
import { OpenTasksPane } from "../summary/components/OpenTasksPane";
import { WorkByLabelPane } from "../summary/components/WorkByLabelPane";
import type { SectionLoad } from "../task/components/sectionLoad";
import { TaskDrawer } from "../task/components/TaskDrawer";
import { useTaskActivity } from "../task/data/useActivity";
import { useCommentWrites, useFailedCommentDraft } from "../task/data/useCommentWrites";
import { useTaskComments } from "../task/data/useComments";
import { refusalOf, UNSAVABLE_TEXT } from "../task/data/schemas";
import { useSubtasks } from "../task/data/useSubtasks";
import { useSubtaskWrites } from "../task/data/useSubtaskWrites";
import type { Subtask } from "../task/types";
import { BoardLoadErrorCard } from "./BoardLoadErrorCard";
import { useLabelWrites, useTaskLabelWrites } from "../labels/data/useLabels";
import { nameTaken } from "../team/data/namedRowWrites";
import { useAssigneeWrites } from "../team/data/useMembers";
import { NAME_TAKEN } from "../team/data/writeSupport";
import {
  CardExtrasContext,
  PEOPLE_LOAD_FAILED,
  useBoardPeople,
  useCardExtrasOf,
} from "./boardPeople";
import { TopBarActions } from "../../app/topBarActions";
import { BoardSummary } from "./components/BoardSummary";
import { FilterBar } from "./components/FilterBar";
import { NoMatches } from "./components/NoMatches";
import "./components/skeleton.css";
import { Board, type TaskStatus } from "./components/Board";
import { DemoDataTag } from "./components/DemoDataTag";
import { EmptyBoard } from "./components/EmptyBoard";
import { StatusSquare } from "./components/StatusSquare";
import { STATUSES } from "./components/statuses";
import { usePendingDeletes } from "./data/pendingDeletes";
import { saveFailures, useSaveError } from "./data/saveFailures";
import { useCreateTask } from "./data/useCreateTask";
import { useDeleteTask } from "./data/useDeleteTask";
import { useLoadSampleBoard } from "./data/useLoadSampleBoard";
import { useMoveTask } from "./data/useMoveTask";
import type { Task } from "./data/types";
import { useTasks } from "./data/useTasks";
import { useTaskSaveStatus } from "./data/useTaskSaveStatus";
import { useUpdateTask } from "./data/useUpdateTask";
import { forgetMissingDemoTasks, useDemoTaskIds } from "./demoTasks";
import { positionInFullColumn } from "./filteredDrop";
import { useBoardFilters } from "./useBoardFilters";
import { useOnline } from "./useOnline";
import { useOpenTask } from "./useOpenTask";
import { isRepeatClick } from "../../components/clicks";

/** No assignees or labels: the quick filters do not look at them. */
const NO_LINKS = { assigneeIds: [], labelIds: [] } as const;

export function BoardPage() {
  const { tasks, isPending, error, reload } = useTasks();
  const createTask = useCreateTask();
  const moveTask = useMoveTask();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const pendingDeletes = usePendingDeletes();
  const url = useOpenTask();
  const online = useOnline();
  const people = useBoardPeople();
  // Every task's subtasks, read once for the board: the cards' counts and the drawer's list.
  const subtasks = useSubtasks();
  const subtaskWrites = useSubtaskWrites();
  const extrasOf = useCardExtrasOf(people, subtasks.progress);
  const assigneeWrites = useAssigneeWrites();
  const taskLabelWrites = useTaskLabelWrites();
  const labelWrites = useLabelWrites();
  const client = useQueryClient();
  const { filters, update: updateFilters, clear: clearFilters } = useBoardFilters();
  const today = todayLocal();
  /** The task just created, whose drawer opens with its title selected. */
  const [justCreated, setJustCreated] = useState<string | null>(null);
  /** A task the command menu created, which arrives with the history entry that opens it. */
  const createdByMenu = createdTaskOf(useLocation().state);

  // A failed refresh of a board that is already on screen keeps the board; the next save or
  // refresh tries again.
  const loadFailed = error !== null && !isPending && tasks.length === 0;
  const sample = useLoadSampleBoard();
  // A loaded board with no task on it, counting tasks waiting to be deleted as gone.
  const empty = !isPending && !loadFailed && tasks.length === 0;

  // Every row the server gave carries the guest's id; an optimistic row has none yet.
  const guestId = tasks.find((task) => task.user_id !== "")?.user_id ?? null;
  const demoIds = useDemoTaskIds(guestId);
  const showDemoTag = demoIds.some((id) => tasks.some((task) => task.id === id));
  useEffect(() => {
    if (!guestId || isPending || loadFailed) return;
    // A task waiting to be deleted may still come back with Undo, so it is not forgotten yet.
    forgetMissingDemoTasks(guestId, new Set([...tasks.map((task) => task.id), ...pendingDeletes]));
  }, [guestId, isPending, loadFailed, tasks, pendingDeletes]);

  // The board shows the tasks that pass the filters, and always the open one, so a new task the
  // filters would hide stays in place until its drawer closes. The summary and panes describe
  // the whole board.
  const filtering = isFiltering(filters);
  const shown = useMemo(
    () =>
      filtering
        ? tasks.filter(
            (task) =>
              task.id === url.id ||
              matchesFilters(
                task,
                {
                  assigneeIds: people.taskAssignees.get(task.id) ?? [],
                  labelIds: people.taskLabels.get(task.id) ?? [],
                },
                filters,
                today,
              ),
          )
        : tasks,
    [filtering, tasks, url.id, people, filters, today],
  );
  const noMatches = filtering && tasks.length > 0 && shown.length === 0;
  // Each quick filter on its own over the whole board, whatever else is on.
  const boardHeadingId = useId();
  const quickCounts = useMemo(() => {
    const count = (quick: QuickFilter) =>
      tasks.filter((task) => matchesFilters(task, NO_LINKS, { ...NO_FILTERS, quick }, today))
        .length;
    return {
      all: count("all"),
      urgent_high: count("urgent_high"),
      due_this_week: count("due_this_week"),
    };
  }, [tasks, today]);
  const listedTasksOnBoard = useMemo(() => {
    const listed = new Set(filters.taskIds ?? []);
    return tasks.filter((task) => listed.has(task.id)).length;
  }, [filters.taskIds, tasks]);
  const summary = useMemo(() => boardSummary(tasks, today), [tasks, today]);

  const onToggleLabel = useCallback(
    (labelId: string) => {
      const labelIds = filters.labelIds.includes(labelId)
        ? filters.labelIds.filter((id) => id !== labelId)
        : [...filters.labelIds, labelId];
      updateFilters({ ...filters, labelIds });
    },
    [filters, updateFilters],
  );

  const openTask = url.id === null ? null : (tasks.find((task) => task.id === url.id) ?? null);
  const saveStatus = useTaskSaveStatus(openTask?.id ?? url.id);
  const taskSaveError = useSaveError(openTask?.id ?? null);
  // A notice belongs to the drawer it was said in: closing it, or moving to another task, ends it.
  // One that arrived after the drawer closed is just as old, so opening ends it too.
  const noticeTask = openTask?.id ?? null;
  useEffect(() => {
    if (noticeTask === null) return;
    saveFailures(client).closeNotices(noticeTask);
    return () => {
      saveFailures(client).closeNotices(noticeTask);
    };
  }, [client, noticeTask]);
  // The board's alert for the team and labels is behind the drawer, so the drawer says it too.
  const saveError =
    taskSaveError ??
    (people.loadFailed ? { message: PEOPLE_LOAD_FAILED, onRetry: people.reload } : null);
  // What the pickers show. Each change is sent as the difference from exactly this selection,
  // captured with it in this render, never re-read from the cache when the click lands.
  const assigneeIds = (openTask && people.taskAssignees.get(openTask.id)) ?? NO_IDS;
  const labelIds = (openTask && people.taskLabels.get(openTask.id)) ?? NO_IDS;
  const openSubtasks = (openTask && subtasks.byTask.get(openTask.id)) ?? NO_SUBTASKS;

  /** The card focus returns to once the drawer closes, kept after the task leaves the URL. */
  const returnTo = useRef<Pick<Task, "id" | "status"> | null>(null);
  const boardRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (openTask) returnTo.current = { id: openTask.id, status: openTask.status };
  }, [openTask]);
  const finalFocus = useCallback(() => focusTarget(returnTo.current, boardRef.current), []);

  /** The sample loaded from the empty board takes its button away: focus goes to the first card. */
  const focusAfterSample = useRef(false);
  useEffect(() => {
    if (empty || !focusAfterSample.current) return;
    focusAfterSample.current = false;
    // Only when focus was lost with the button, never taken from somewhere the person moved to.
    if (document.activeElement && document.activeElement !== document.body) return;
    boardRef.current?.querySelector<HTMLElement>("[data-open]")?.focus();
  }, [empty]);

  /** A card brought back by Undo, to focus once it is on the board again. */
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    const title = refocus.current ? cardTitle(refocus.current) : null;
    if (!title) return;
    title.focus();
    refocus.current = null;
  }, [tasks]);

  /** Deletes the open task with Undo; focus goes to its neighbour once the drawer closes. */
  const onDelete = () => {
    if (!openTask) return;
    const { id, status } = openTask;
    const column = sortByPosition(tasks.filter((task) => task.status === status));
    const index = column.findIndex((task) => task.id === id);
    const neighbour = column[index + 1] ?? column[index - 1];
    // With no neighbour the card is gone, so focus falls back to its column's "+".
    returnTo.current = neighbour ? { id: neighbour.id, status } : { id, status };
    deleteTask(id, () => {
      refocus.current = id;
      // Undo may come before the drawer has finished closing: its final focus then goes to the
      // card that came back too, so the order of the two never matters.
      returnTo.current = { id, status };
    });
    url.close();
  };

  // A `?task=` that is not a UUID, or names no task this guest has (unknown, another guest's, or
  // a create that was rolled back), closes the drawer the same way and says nothing about it.
  // A task waiting to be deleted counts as not found too.
  const leadsNowhere =
    url.malformed ||
    (url.id !== null &&
      (pendingDeletes.has(url.id) ||
        (!isPending && !loadFailed && !openTask && saveStatus !== "saving")));
  const { drop } = url;
  useEffect(() => {
    if (leadsNowhere) drop();
  }, [leadsNowhere, drop]);

  const { open } = url;
  const onCreate = useCallback(
    (status: TaskStatus) => {
      const { id } = createTask({ status });
      setJustCreated(id);
      open(id);
    },
    [createTask, open],
  );

  const onOpen = useCallback(
    (id: string) => {
      setJustCreated(null);
      open(id);
    },
    [open],
  );

  /** A drop is worked out among the cards on screen; it lands in the full column. */
  const onMove = useCallback(
    (id: string, status: TaskStatus, position: number) => {
      moveTask({ id, status, position: positionInFullColumn(tasks, shown, id, status, position) });
    },
    [moveTask, tasks, shown],
  );

  /** A status change from the drawer is a move to the bottom of the new column. */
  const onStatusChange = (status: TaskStatus) => {
    if (!openTask || status === openTask.status) return;
    const last = sortByPosition(
      tasks.filter((task) => task.status === status && task.id !== openTask.id),
    ).at(-1);
    moveTask({ id: openTask.id, status, position: positionBetween(last?.position ?? null, null) });
  };

  const edit = (patch: Parameters<typeof updateTask>[0]["patch"]) => {
    if (openTask) updateTask({ id: openTask.id, patch });
  };

  return (
    <CardExtrasContext value={extrasOf}>
      <title>Board · Playbook</title>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1.5">
          <h1 className="m-0 text-page-title font-(--weight-semibold)">Board</h1>
          {!loadFailed && (
            <WhileLoading loading={isPending} shimmer={false}>
              <BoardSummary summary={summary} />
            </WhileLoading>
          )}
        </div>
      </div>
      <TopBarActions>
        {showDemoTag && <DemoDataTag />}
        <button
          type="button"
          onClick={(event) => {
            if (!isRepeatClick(event)) onCreate("todo");
          }}
          className="pressable touch-target inline-flex h-(--control-height) cursor-pointer items-center gap-1.5 rounded-control border-0 bg-accent px-3 text-control font-(--weight-semibold) whitespace-nowrap text-accent-ink max-md:size-(--target-touch) max-md:justify-center max-md:px-0"
        >
          <PlusIcon className="size-3.5" />
          {/* The name stays when a phone shows the icon alone. */}
          <span className="max-md:sr-only">New task</span>
        </button>
      </TopBarActions>
      {online ? null : <OfflineBanner />}
      {people.loadFailed && !loadFailed && <PeopleLoadAlert onRetry={people.reload} />}
      {/* Shown on an empty board too, so the board below stays put when the sample arrives. */}
      {!loadFailed && (
        <div className="grid grid-cols-12 gap-3.5">
          <div className="col-span-12 md:col-span-5 [&>section]:h-full">
            <WhileLoading loading={isPending}>
              <OpenTasksPane tasks={tasks} today={today} />
            </WhileLoading>
          </div>
          <div className="col-span-12 md:col-span-7 [&>section]:h-full">
            <WhileLoading loading={isPending}>
              <DueAheadPane tasks={tasks} today={today} onOpenTask={onOpen} />
            </WhileLoading>
          </div>
        </div>
      )}
      <section
        ref={boardRef}
        tabIndex={-1}
        aria-labelledby={boardHeadingId}
        aria-busy={isPending}
        className="surface-pane flex min-w-0 flex-col gap-3.5 rounded-pane p-(--pane-padding)"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-1">
          <h2 id={boardHeadingId} className="m-0 text-pane-title font-(--weight-semibold)">
            Board
          </h2>
          {/* The column headers say the same, so this key is for the eye only. */}
          <div aria-hidden="true" className="flex gap-3 text-meta-lg text-fg-2 max-md:hidden">
            {STATUSES.map((status) => (
              <span key={status.id} className="flex items-center gap-1.5">
                <StatusSquare color={status.color} />
                {status.name}
              </span>
            ))}
          </div>
          {!loadFailed && !empty && (
            <FilterBar
              filters={filters}
              members={people.members}
              labels={people.labels}
              listedTasksOnBoard={listedTasksOnBoard}
              quickCounts={quickCounts}
              onChange={updateFilters}
              onClear={clearFilters}
            />
          )}
        </div>
        {loadFailed ? (
          <BoardLoadErrorCard message={error.message} onReload={reload} />
        ) : empty ? (
          <EmptyBoard
            onAddFirstTask={() => {
              onCreate("todo");
            }}
            onLoadSample={() => {
              focusAfterSample.current = true;
              sample.load();
            }}
            isLoadingSample={sample.isLoading}
          />
        ) : (
          <>
            {noMatches ? (
              <NoMatches onClear={clearFilters} />
            ) : (
              <Board
                tasks={shown}
                isPending={isPending}
                onCreate={onCreate}
                onMove={onMove}
                onOpen={onOpen}
              />
            )}
          </>
        )}
      </section>
      {!loadFailed && !empty && (
        <div className="grid grid-cols-12 gap-3.5">
          <div className="col-span-12 md:col-span-7 [&>section]:h-full">
            <WhileLoading loading={isPending}>
              <WorkByLabelPane
                tasks={tasks}
                labels={people.labels}
                taskLabels={people.taskLabels}
                activeLabelIds={filters.labelIds}
                onToggleLabel={onToggleLabel}
              />
            </WhileLoading>
          </div>
          <div className="col-span-12 md:col-span-5 [&>section]:h-full">
            <WhileLoading loading={isPending}>
              <NextUpTable tasks={tasks} today={today} onOpenTask={onOpen} />
            </WhileLoading>
          </div>
        </div>
      )}
      <BoardTaskDrawer
        task={openTask}
        selectTitleOnOpen={
          openTask !== null && (openTask.id === justCreated || openTask.id === createdByMenu)
        }
        onClose={url.close}
        finalFocus={finalFocus}
        saveError={saveError}
        onTitleCommit={(title) => {
          edit({ title });
        }}
        status={saveStatus}
        onStatusChange={onStatusChange}
        onPriorityChange={(priority) => {
          edit({ priority });
        }}
        onDueDateChange={(due_date) => {
          edit({ due_date });
        }}
        onDescriptionCommit={(description) => {
          edit({ description });
        }}
        onDelete={onDelete}
        {...(people.ready ? {} : { peopleStatus: people.loadFailed ? "unavailable" : "loading" })}
        members={people.members}
        assigneeIds={assigneeIds}
        onAssigneesChange={(next) => {
          if (openTask) assigneeWrites.set(openTask.id, next, assigneeIds);
        }}
        onCreateMember={(name) => {
          if (openTask) assigneeWrites.createAndAttach(openTask.id, name);
        }}
        labels={people.labels}
        labelIds={labelIds}
        onLabelsChange={(next) => {
          if (openTask) taskLabelWrites.set(openTask.id, next, labelIds);
        }}
        onCreateLabel={(name) => {
          if (!openTask) return;
          // Checked here too, so the drawer can say why nothing was created.
          if (nameTaken(people.labels, name.trim())) {
            saveFailures(client).add(openTask.id, ["task-labels"], NAME_TAKEN, null);
            return;
          }
          taskLabelWrites.createAndAttach(openTask.id, name);
        }}
        onRenameLabel={(id, name) => {
          labelWrites.rename(id, name, openTask?.id);
        }}
        onRecolorLabel={(id, color) => {
          labelWrites.recolor(id, color, openTask?.id);
        }}
        onDeleteLabel={(id) => {
          labelWrites.remove(id, openTask?.id);
        }}
        subtasks={openSubtasks}
        // A failed read is said here, once, and not on every card: the cards show no count.
        subtasksLoad={sectionLoad(subtasks)}
        checkSubtaskTitle={unsavableText}
        onSubtaskAdd={(title) => (openTask ? subtaskWrites.add(openTask.id, title) : undefined)}
        onSubtaskToggle={(id, done) => {
          if (openTask) subtaskWrites.toggle(openTask.id, id, done);
        }}
        onSubtaskRename={(id, title) => {
          if (openTask) subtaskWrites.rename(openTask.id, id, title);
        }}
        onSubtaskRemove={(id) => {
          if (openTask) subtaskWrites.remove(openTask.id, id);
        }}
        onSubtaskMove={(id, position) => {
          if (openTask) subtaskWrites.move(openTask.id, id, position);
        }}
      />
    </CardExtrasContext>
  );
}

const NO_IDS: readonly string[] = [];
const NO_SUBTASKS: readonly Subtask[] = [];

/** A read's state as a drawer section shows it. */
function sectionLoad(read: {
  isPending: boolean;
  error: { message: string } | null;
  reload: () => unknown;
}): SectionLoad {
  return {
    isPending: read.isPending,
    error: read.error?.message ?? null,
    onRetry: () => {
      void read.reload();
    },
  };
}

/** The error a subtask title shows before it is sent, when the database could not store it. */
const unsavableText = (title: string) => (refusalOf(title) === "unsavable" ? UNSAVABLE_TEXT : null);

type DrawerProps = ComponentProps<typeof TaskDrawer>;

/**
 * The drawer, with the comments and history of the task it shows. They are read only once a task
 * has been opened, and the last one stays read while the drawer animates out.
 */
function BoardTaskDrawer(props: DrawerProps) {
  const [timelineId, setTimelineId] = useState<string | null>(null);
  if (props.task && props.task.id !== timelineId) setTimelineId(props.task.id);
  return timelineId === null ? (
    <TaskDrawer {...props} />
  ) : (
    <TimelineDrawer taskId={timelineId} {...props} />
  );
}

function TimelineDrawer({ taskId, ...props }: DrawerProps & { taskId: string }) {
  const comments = useTaskComments(taskId);
  const activity = useTaskActivity(taskId);
  const { send } = useCommentWrites();
  // Kept outside the drawer, so a comment that failed to send survives closing it.
  const failed = useFailedCommentDraft(taskId);
  return (
    <TaskDrawer
      {...props}
      comments={comments.comments}
      commentsLoad={sectionLoad(comments)}
      onCommentSend={(body) => send(taskId, body)}
      failedComment={
        failed && { body: failed.body, onRetry: failed.retry, onDiscard: failed.discard }
      }
      activity={activity.activity}
      activityLoad={sectionLoad(activity)}
    />
  );
}

/** Said once for the whole board when the team or labels could not load; the board still works. */
function PeopleLoadAlert({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="surface-float flex items-center gap-2.5 rounded-card px-3.5 py-2.5 text-control text-fg-1"
    >
      <span className="min-w-0">
        {PEOPLE_LOAD_FAILED} Cards show no assignees or labels until they load.
      </span>
      <button
        type="button"
        onClick={onRetry}
        className="control ml-auto h-(--control-height-sm) shrink-0 cursor-pointer rounded-control border-0 bg-accent px-3 font-(--weight-semibold) text-accent-ink"
      >
        Retry
      </button>
    </div>
  );
}

/**
 * While the board loads, a pane is drawn from no tasks to hold its own size, hidden and inert,
 * under a shimmer, so nothing moves when the tasks arrive.
 */
function WhileLoading({
  loading,
  shimmer = true,
  children,
}: {
  loading: boolean;
  shimmer?: boolean;
  children: ReactNode;
}) {
  if (!loading) return children;
  return (
    <div aria-hidden="true" inert className="relative h-full">
      <div className="invisible h-full">{children}</div>
      {shimmer && (
        <div data-skeleton-pane className="skeleton-shimmer absolute inset-0 rounded-pane" />
      )}
    </div>
  );
}

/** The `createdTask` the command menu puts in the history entry it opens a new task with. */
function createdTaskOf(state: unknown): string | null {
  if (typeof state !== "object" || state === null) return null;
  const { createdTask } = state as { createdTask?: unknown };
  return typeof createdTask === "string" ? createdTask : null;
}

/**
 * Where focus goes when the drawer closes: the card's title, wherever the card now is; if the
 * card is gone, its column's "+"; failing that, the board's first button, or the board itself.
 * Never the page.
 */
function focusTarget(
  card: Pick<Task, "id" | "status"> | null,
  board: HTMLElement | null,
): HTMLElement | null {
  if (!card) return board;
  const title = cardTitle(card.id);
  const name = STATUSES.find((status) => status.id === card.status)?.name;
  const add = name
    ? document.querySelector<HTMLElement>(
        `button[aria-label="${CSS.escape(`Add task to ${name}`)}"]`,
      )
    : null;
  // On an emptied board that is "Add your first task".
  const first = board?.querySelector<HTMLElement>("button") ?? null;
  return title ?? add ?? first ?? board;
}

/** A card's title button, which opens it. */
function cardTitle(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(id)}"] [data-open]`);
}
