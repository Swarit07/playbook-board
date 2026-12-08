import { useId } from "react";
import { CheckIcon } from "../../../components/icons";
import { SWATCH_CLASS } from "../../../components/swatches";
import { toLabelColor } from "../../../lib/colors";
import type { Task } from "../../board/data/types";
import type { Label } from "../../labels/types";
import { treemapLayout } from "../treemap";
import { workByLabel, type LabelTile } from "../workByLabel";
import { PANE } from "./styles";

interface WorkByLabelPaneProps {
  tasks: readonly Task[];
  labels: readonly Label[];
  /** Task id to label ids. */
  taskLabels: ReadonlyMap<string, readonly string[]>;
  activeLabelIds: readonly string[];
  onToggleLabel: (labelId: string) => void;
}

/**
 * A tile's name. It starts with the words the tile shows, in order (name, count, share), so speech
 * input can say them; the noun goes in brackets, which screen readers read and name matching skips.
 */
const tileName = (tile: LabelTile) =>
  `${tile.name}, ${String(tile.count)} (${tile.count === 1 ? "task" : "tasks"}), ${String(tile.percent)}%`;

/** A tile's insides: the name with its swatch dot, then the count and share. */
function TileBody({ tile, active }: { tile: LabelTile; active: boolean }) {
  return (
    <>
      <span className="flex min-w-0 items-center gap-1.5 font-mono text-(length:--text-axis) font-(--weight-semibold) tracking-(--tracking-label) uppercase">
        {active ? (
          <CheckIcon className="flex-none" />
        ) : (
          <span
            aria-hidden="true"
            className="size-2.5 flex-none rounded-(--status-radius) bg-(--label-gray-ink)"
          />
        )}
        <span className="truncate">{tile.name}</span>
      </span>{" "}
      <span className="flex items-end justify-between gap-1.5">
        <span className="font-mono text-(length:--text-tile-count) leading-none font-(--weight-medium) tracking-(--tracking-kpi)">
          {tile.count}
        </span>{" "}
        <span className="rounded-(--radius-control-sm) bg-canvas px-1.5 py-0.5 font-mono text-(length:--text-axis) font-(--weight-semibold) text-fg-1">
          {tile.percent}%
        </span>
      </span>
    </>
  );
}

/**
 * Work by label: a treemap of tasks per label, each label tile a toggle for the board's label
 * filter. The active tile carries a ring and a check and the others dim. Unlabeled work gets a
 * plain neutral tile, since there is no filter for it. A table repeats the numbers as text.
 */
export function WorkByLabelPane({
  tasks,
  labels,
  taskLabels,
  activeLabelIds,
  onToggleLabel,
}: WorkByLabelPaneProps) {
  const headingId = useId();
  const { tiles } = workByLabel(tasks, labels, taskLabels);
  const keyOf = (tile: LabelTile) => tile.labelId ?? "unlabeled";
  const rects = new Map(
    treemapLayout(
      tiles.map((tile) => ({ key: keyOf(tile), count: tile.count })),
      100,
      100,
    ).map((rect) => [rect.key, rect]),
  );
  const filtering = activeLabelIds.length > 0;

  return (
    <section aria-labelledby={headingId} className={`${PANE} flex-col gap-3.5`}>
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <h2 id={headingId} className="m-0 text-(length:--text-pane-title) font-(--weight-semibold)">
          Work by label
        </h2>
        <span className="text-(length:--text-meta-lg) text-fg-2">
          Select a tile to filter the board
        </span>
      </div>
      {tiles.length === 0 ? (
        <p className="m-0 grid h-(--treemap-height) place-items-center rounded-(--radius-well-lg) bg-well text-meta text-fg-3">
          No tasks yet.
        </p>
      ) : (
        <div className="relative -m-0.75 h-[calc(var(--treemap-height)_+_0.375rem)]">
          {tiles.map((tile) => {
            const rect = rects.get(keyOf(tile));
            if (!rect) return null;
            const place = {
              left: `${String(rect.x)}%`,
              top: `${String(rect.y)}%`,
              width: `${String(rect.w)}%`,
              height: `${String(rect.h)}%`,
            };
            const shape =
              "flex h-full w-full min-w-0 flex-col justify-between overflow-hidden rounded-(--radius-well) border-0 px-3 py-2.75 text-left shadow-(--tile-highlight)";
            if (tile.labelId === null) {
              return (
                <div key="unlabeled" className="absolute p-0.75" style={place}>
                  <div
                    data-testid="tile-unlabeled"
                    className={`${shape} bg-(--control-fill) text-fg-2 ${filtering ? "opacity-(--dim-opacity)" : ""}`}
                  >
                    <TileBody tile={tile} active={false} />
                  </div>
                </div>
              );
            }
            const labelId = tile.labelId;
            const active = activeLabelIds.includes(labelId);
            return (
              <div key={labelId} className="absolute p-0.75" style={place}>
                <button
                  type="button"
                  aria-pressed={active}
                  aria-label={tileName(tile)}
                  onClick={() => {
                    onToggleLabel(labelId);
                  }}
                  className={[
                    shape,
                    "cursor-pointer transition-opacity duration-(--duration-press)",
                    SWATCH_CLASS[toLabelColor(tile.color)],
                    active ? "shadow-(--tile-ring-active)" : "",
                    filtering && !active ? "opacity-(--dim-opacity)" : "",
                  ].join(" ")}
                >
                  <TileBody tile={tile} active={active} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {tiles.length > 0 && (
        <table aria-label="Tasks by label" className="sr-only">
          <thead>
            <tr>
              <th scope="col">Label</th>
              <th scope="col">Tasks</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            {tiles.map((tile) => (
              <tr key={keyOf(tile)}>
                <th scope="row">{tile.name}</th>
                <td>{tile.count}</td>
                <td>{tile.percent}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
