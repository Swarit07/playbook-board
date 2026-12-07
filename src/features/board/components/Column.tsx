import { useId } from "react";
import { PlusIcon } from "../../../components/icons";
import { IconButton } from "../../../components/IconButton";
import { StatusSquare } from "./StatusSquare";
import type { StatusInfo, Task } from "./statuses";
import { TaskCard, type MoveDirection } from "./TaskCard";

interface ColumnProps {
  status: StatusInfo;
  tasks: readonly Task[];
  previous: StatusInfo | null;
  next: StatusInfo | null;
  onCreate: () => void;
  onMove: (task: Task, direction: MoveDirection) => void;
  onOpen: (id: string) => void;
}

/** One column well: header with status, name, count and "+", then its cards or the empty text. */
export function Column({ status, tasks, previous, next, onCreate, onMove, onOpen }: ColumnProps) {
  const headingId = useId();
  const count = tasks.length;

  return (
    <section
      aria-label={`${status.name}, ${String(count)} ${count === 1 ? "task" : "tasks"}`}
      className="flex min-h-(--column-min-height) snap-start flex-col gap-(--card-gap) rounded-float bg-well p-(--column-padding) shadow-(--well-ring)"
    >
      <div className="flex h-(--column-header-height) flex-none items-center gap-2 pr-1.5 pl-2">
        <StatusSquare color={status.color} />
        <h2 id={headingId} className="m-0 text-control font-(--weight-semibold)">
          {status.name}
        </h2>
        <span aria-hidden="true" className="font-mono text-meta text-fg-3">
          {count}
        </span>
        <IconButton
          label={`Add task to ${status.name}`}
          onClick={onCreate}
          className="ml-auto size-6.5 bg-transparent text-fg-2 pointer-coarse:-my-2.5"
        >
          <PlusIcon />
        </IconButton>
      </div>

      {count === 0 ? (
        <p className="m-0 grid min-h-30 flex-1 place-items-center rounded-card p-4 text-center text-control leading-normal text-fg-2 shadow-(--empty-ring)">
          <span>
            Nothing here yet. <br />
            Drag a card in or press +.
          </span>
        </p>
      ) : (
        <ul
          aria-labelledby={headingId}
          className="m-0 flex list-none flex-col gap-(--card-gap) p-0"
        >
          {tasks.map((task) => (
            <li key={task.id}>
              <TaskCard
                task={task}
                previous={previous}
                next={next}
                done={status.id === "done"}
                onMove={(direction) => {
                  onMove(task, direction);
                }}
                onOpen={() => {
                  onOpen(task.id);
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
