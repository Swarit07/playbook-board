import { useCallback, useEffect, useRef, useState } from "react";
import { PlusIcon } from "../../components/icons";
import { sortByPosition, positionBetween } from "../../lib/position";
import { TaskDrawer } from "../task/components/TaskDrawer";
import { BoardLoadErrorCard } from "./BoardLoadErrorCard";
import { Board, type TaskStatus } from "./components/Board";
import { STATUSES } from "./components/statuses";
import { useCreateTask } from "./data/useCreateTask";
import { useMoveTask } from "./data/useMoveTask";
import type { Task } from "./data/types";
import { useTasks } from "./data/useTasks";
import { useTaskSaveStatus } from "./data/useTaskSaveStatus";
import { useUpdateTask } from "./data/useUpdateTask";
import { OfflineNotice } from "./OfflineNotice";
import { useOnline } from "./useOnline";
import { useOpenTask } from "./useOpenTask";

export function BoardPage() {
  const { tasks, isPending, error, reload } = useTasks();
  const createTask = useCreateTask();
  const moveTask = useMoveTask();
  const updateTask = useUpdateTask();
  const url = useOpenTask();
  const online = useOnline();
  /** The task just created, whose drawer opens with its title selected. */
  const [justCreated, setJustCreated] = useState<string | null>(null);

  // A failed refresh of a board that is already on screen keeps the board; the next save or
  // refresh tries again.
  const loadFailed = error !== null && !isPending && tasks.length === 0;

  const openTask = url.id === null ? null : (tasks.find((task) => task.id === url.id) ?? null);
  const saveStatus = useTaskSaveStatus(openTask?.id ?? url.id);

  /** The card focus returns to once the drawer closes, kept after the task leaves the URL. */
  const returnTo = useRef<Pick<Task, "id" | "status"> | null>(null);
  const boardRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (openTask) returnTo.current = { id: openTask.id, status: openTask.status };
  }, [openTask]);
  const finalFocus = useCallback(() => focusTarget(returnTo.current, boardRef.current), []);

  // A `?task=` that is not a UUID, or names no task this guest has (unknown, another guest's, or
  // a create that was rolled back), closes the drawer the same way and says nothing about it.
  const leadsNowhere =
    url.malformed ||
    (url.id !== null && !isPending && !loadFailed && !openTask && saveStatus !== "saving");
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
        <h1 className="m-0 text-page-title font-(--weight-semibold)">Board</h1>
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
      {online ? null : <OfflineNotice />}
      <section
        ref={boardRef}
        tabIndex={-1}
        aria-label="Board"
        aria-busy={isPending}
        className="surface-pane flex min-w-0 flex-col gap-3.5 rounded-pane p-(--pane-padding-lg)"
      >
        {loadFailed ? (
          <BoardLoadErrorCard message={error.message} onReload={reload} />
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
        onDelete={() => undefined}
      />
    </>
  );
}

/**
 * Where focus goes when the drawer closes: the card's title, wherever the card now is; if the
 * card is gone, its column's "+"; failing that, the board itself. Never the page.
 */
function focusTarget(
  card: Pick<Task, "id" | "status"> | null,
  board: HTMLElement | null,
): HTMLElement | null {
  if (!card) return board;
  const title = document.querySelector<HTMLElement>(
    `[data-task-id="${CSS.escape(card.id)}"] [data-open]`,
  );
  const name = STATUSES.find((status) => status.id === card.status)?.name;
  const add = name
    ? document.querySelector<HTMLElement>(
        `button[aria-label="${CSS.escape(`Add task to ${name}`)}"]`,
      )
    : null;
  return title ?? add ?? board;
}
