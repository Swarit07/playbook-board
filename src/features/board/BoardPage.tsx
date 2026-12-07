import { useCallback } from "react";
import { PlusIcon } from "../../components/icons";
import { BoardLoadErrorCard } from "./BoardLoadErrorCard";
import { Board, type TaskStatus } from "./components/Board";
import { useCreateTask } from "./data/useCreateTask";
import { useMoveTask } from "./data/useMoveTask";
import { useTasks } from "./data/useTasks";
import { OfflineNotice } from "./OfflineNotice";
import { useOnline } from "./useOnline";
import { useOpenTask } from "./useOpenTask";
import { useUnsavedWritesWarning } from "./useUnsavedWritesWarning";

export function BoardPage() {
  const { tasks, isPending, error, reload } = useTasks();
  const createTask = useCreateTask();
  const moveTask = useMoveTask();
  const openTask = useOpenTask();
  const online = useOnline();
  useUnsavedWritesWarning();

  const onCreate = useCallback(
    (status: TaskStatus) => {
      openTask(createTask({ status }).id);
    },
    [createTask, openTask],
  );

  const onMove = useCallback(
    (id: string, status: TaskStatus, position: number) => {
      moveTask({ id, status, position });
    },
    [moveTask],
  );

  // A failed refresh of a board that is already on screen keeps the board; the next save or
  // refresh tries again.
  const loadFailed = error !== null && !isPending && tasks.length === 0;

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
            onOpen={openTask}
          />
        )}
      </section>
    </>
  );
}
