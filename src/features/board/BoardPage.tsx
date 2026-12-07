import { useCallback, useEffect, useRef, useState } from "react";
import { PlusIcon } from "../../components/icons";
import { OfflineBanner } from "../../components/OfflineBanner";
import { sortByPosition, positionBetween } from "../../lib/position";
import { TaskDrawer } from "../task/components/TaskDrawer";
import { BoardLoadErrorCard } from "./BoardLoadErrorCard";
import { Board, type TaskStatus } from "./components/Board";
import { DemoDataTag } from "./components/DemoDataTag";
import { EmptyBoard } from "./components/EmptyBoard";
import { STATUSES } from "./components/statuses";
import { usePendingDeletes } from "./data/pendingDeletes";
import { useSaveError } from "./data/saveFailures";
import { useCreateTask } from "./data/useCreateTask";
import { useDeleteTask } from "./data/useDeleteTask";
import { useLoadSampleBoard } from "./data/useLoadSampleBoard";
import { useMoveTask } from "./data/useMoveTask";
import type { Task } from "./data/types";
import { useTasks } from "./data/useTasks";
import { useTaskSaveStatus } from "./data/useTaskSaveStatus";
import { useUpdateTask } from "./data/useUpdateTask";
import { forgetMissingDemoTasks, useDemoTaskIds } from "./demoTasks";
import { useOnline } from "./useOnline";
import { useOpenTask } from "./useOpenTask";

export function BoardPage() {
  const { tasks, isPending, error, reload } = useTasks();
  const createTask = useCreateTask();
  const moveTask = useMoveTask();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const pendingDeletes = usePendingDeletes();
  const url = useOpenTask();
  const online = useOnline();
  /** The task just created, whose drawer opens with its title selected. */
  const [justCreated, setJustCreated] = useState<string | null>(null);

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

  const openTask = url.id === null ? null : (tasks.find((task) => task.id === url.id) ?? null);
  const saveStatus = useTaskSaveStatus(openTask?.id ?? url.id);
  const saveError = useSaveError(openTask?.id ?? null);

  /** The card focus returns to once the drawer closes, kept after the task leaves the URL. */
  const returnTo = useRef<Pick<Task, "id" | "status"> | null>(null);
  const boardRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (openTask) returnTo.current = { id: openTask.id, status: openTask.status };
  }, [openTask]);
  const finalFocus = useCallback(() => focusTarget(returnTo.current, boardRef.current), []);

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

  const onMove = useCallback(
    (id: string, status: TaskStatus, position: number) => {
      moveTask({ id, status, position });
    },
    [moveTask],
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
    <>
      <title>Board · Playbook</title>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="m-0 text-page-title font-(--weight-semibold)">Board</h1>
          {showDemoTag && <DemoDataTag />}
        </div>
        <button
          type="button"
          onClick={() => {
            onCreate("todo");
          }}
          className="inline-flex h-(--control-height) cursor-pointer items-center gap-1.5 rounded-control border-0 bg-accent px-3 text-control font-(--weight-semibold) whitespace-nowrap text-accent-ink"
        >
          <PlusIcon className="size-3.5" />
          New task
        </button>
      </div>
      {online ? null : <OfflineBanner />}
      <section
        ref={boardRef}
        tabIndex={-1}
        aria-label="Board"
        aria-busy={isPending}
        className="surface-pane flex min-w-0 flex-col gap-3.5 rounded-pane p-(--pane-padding-lg)"
      >
        {loadFailed ? (
          <BoardLoadErrorCard message={error.message} onReload={reload} />
        ) : empty ? (
          <EmptyBoard
            onAddFirstTask={() => {
              onCreate("todo");
            }}
            onLoadSample={sample.load}
            isLoadingSample={sample.isLoading}
          />
        ) : (
          <Board
            tasks={tasks}
            isPending={isPending}
            onCreate={onCreate}
            onMove={onMove}
            onOpen={onOpen}
          />
        )}
      </section>
      <TaskDrawer
        task={openTask}
        selectTitleOnOpen={openTask !== null && openTask.id === justCreated}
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
      />
    </>
  );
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
