import { useId } from "react";
import { isRepeatClick } from "../../../components/clicks";

interface EmptyBoardProps {
  onAddFirstTask: () => void;
  onLoadSample: () => void;
  /** Both actions wait while the sample board is being added. */
  isLoadingSample: boolean;
}

/** A first-visit board with no tasks (D15): add one, or load the sample board to look around. */
export function EmptyBoard({ onAddFirstTask, onLoadSample, isLoadingSample }: EmptyBoardProps) {
  const titleId = useId();
  const button =
    "control h-(--control-height) cursor-pointer rounded-control border-0 px-3.5 text-control font-(--weight-semibold) disabled:cursor-default disabled:opacity-(--disabled-opacity)";

  return (
    <div className="flex min-h-(--column-min-height) items-center justify-center p-5">
      <section
        aria-labelledby={titleId}
        className="surface-float flex w-full max-w-100 flex-col gap-4 rounded-float p-(--pane-padding-lg)"
      >
        <h2 id={titleId} className="m-0 text-(length:--text-pane-title) font-(--weight-semibold)">
          Your board is empty
        </h2>
        <p className="m-0 text-body leading-normal text-fg-2">
          Add a task to start planning, or load a sample board to see how cards, columns and due
          dates work.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={(event) => {
              if (!isRepeatClick(event)) onAddFirstTask();
            }}
            disabled={isLoadingSample}
            className={`${button} bg-accent text-accent-ink hover:bg-accent hover:text-accent-ink`}
          >
            Add your first task
          </button>
          <button
            type="button"
            onClick={(event) => {
              if (!isRepeatClick(event)) onLoadSample();
            }}
            disabled={isLoadingSample}
            className={`${button} bg-(--control-fill) text-fg-1`}
          >
            Load sample board
          </button>
        </div>
        <p role="status" className="m-0 text-meta text-fg-2 empty:hidden">
          {isLoadingSample ? "Loading the sample board…" : ""}
        </p>
      </section>
    </div>
  );
}
