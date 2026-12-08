import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { useId, useRef } from "react";
import { Avatar } from "../../../components/Avatar";
import { AvatarStack } from "../../../components/AvatarStack";
import { CheckIcon, CloseIcon } from "../../../components/icons";
import { MultiPicker } from "../../../components/MultiPicker";
import { isFiltering, TEXT_MAX, type BoardFilters, type QuickFilter } from "../../../lib/filters";
import { LabelTag } from "../../labels/components/LabelTag";
import type { Label } from "../../labels/types";
import type { Member } from "../../team/types";

interface FilterBarProps {
  filters: BoardFilters;
  members: readonly Member[];
  labels: readonly Label[];
  /**
   * How many of a quick answer's listed tasks are still on the board, for its chip. The list is a
   * snapshot, so the chip never claims more tasks than it shows.
   */
  listedTasksOnBoard?: number;
  /** How many tasks each quick filter shows on its own, over the whole board. */
  quickCounts?: Readonly<Record<QuickFilter, number>>;
  /** The whole filter set with one part changed. */
  onChange: (next: BoardFilters) => void;
  onClear: () => void;
}

const QUICK: readonly { id: QuickFilter; name: string }[] = [
  { id: "all", name: "All" },
  { id: "urgent_high", name: "Urgent and high" },
  { id: "due_this_week", name: "Due this week" },
];

const isQuick = (value: unknown): value is QuickFilter => QUICK.some((quick) => quick.id === value);

/** A 28 px filter control: a quiet ring at rest, `--accent-tint` with a stronger ring when on. */
const CONTROL =
  "control flex h-(--control-height-sm) cursor-pointer items-center gap-1.5 rounded-control border-0 bg-transparent px-2.5 text-control whitespace-nowrap text-fg-2 shadow-(--filter-ring) data-active:bg-accent-tint data-active:text-fg-1 data-active:shadow-(--filter-ring-active) data-checked:bg-accent-tint data-checked:text-fg-1 data-checked:shadow-(--filter-ring-active)";

/**
 * The board's filters: title text, one quick filter, assignees and labels, and Clear while any
 * is on. Every change hands back the whole set with only its own part changed.
 */
export function FilterBar({
  filters,
  members,
  labels,
  listedTasksOnBoard,
  quickCounts,
  onChange,
  onClear,
}: FilterBarProps) {
  const listed = filters.taskIds ?? [];
  const listedCount = listedTasksOnBoard ?? listed.length;
  const quickLabelId = useId();
  const textRef = useRef<HTMLInputElement>(null);
  const hasText = filters.text.trim() !== "";

  return (
    <div
      role="group"
      aria-label="Filters"
      className="ml-auto flex max-w-full min-w-0 flex-wrap items-center gap-1.5 pointer-coarse:gap-y-4"
    >
      <span id={quickLabelId} className="sr-only">
        Quick filter
      </span>
      <RadioGroup
        aria-labelledby={quickLabelId}
        value={filters.quick}
        onValueChange={(value: unknown) => {
          if (isQuick(value) && value !== filters.quick) onChange({ ...filters, quick: value });
        }}
        className="flex flex-wrap gap-1.5 pointer-coarse:gap-y-4"
      >
        {QUICK.map((quick) => {
          const count = quickCounts?.[quick.id];
          return (
            <Radio.Root
              key={quick.id}
              value={quick.id}
              aria-label={
                count === undefined
                  ? undefined
                  : `${quick.name}, ${String(count)} ${count === 1 ? "task" : "tasks"}`
              }
              className={CONTROL}
            >
              <Radio.Indicator className="-ml-0.5 flex">
                <CheckIcon />
              </Radio.Indicator>
              {quick.name}
              {count !== undefined && (
                <span className="font-mono text-(length:--text-filter-count) text-fg-3">
                  {count}
                </span>
              )}
            </Radio.Root>
          );
        })}
      </RadioGroup>

      <MultiPicker
        label="Assignees"
        entries={members}
        selectedIds={filters.assigneeIds}
        onChange={(ids) => {
          onChange({ ...filters, assigneeIds: ids });
        }}
        emptyText="No team members yet."
        searchPlaceholder="Find a member"
        emptyValue="Assignee"
        triggerClassName={CONTROL}
        renderValue={(chosen) => <AvatarStack members={chosen} />}
        renderEntry={(member) => (
          <>
            <Avatar member={member} />
            <span className="min-w-0 truncate">{member.name}</span>
          </>
        )}
      />
      <MultiPicker
        label="Labels"
        entries={labels}
        selectedIds={filters.labelIds}
        onChange={(ids) => {
          onChange({ ...filters, labelIds: ids });
        }}
        emptyText="No labels yet."
        searchPlaceholder="Find a label"
        emptyValue="Label"
        triggerClassName={CONTROL}
        renderValue={(chosen) => chosen.map((label) => <LabelTag key={label.id} label={label} />)}
        renderEntry={(label) => <LabelTag label={label} />}
      />

      <label
        data-active={hasText ? "" : undefined}
        className="touch-target flex h-(--control-height-sm) items-center rounded-control px-2 shadow-(--filter-ring) focus-within:shadow-(--filter-ring-active) data-active:bg-accent-tint data-active:shadow-(--filter-ring-active)"
      >
        <span className="sr-only">Filter by title</span>
        <input
          ref={textRef}
          type="search"
          value={filters.text}
          maxLength={TEXT_MAX}
          placeholder="Filter by title"
          onChange={(event) => {
            onChange({ ...filters, text: event.target.value });
          }}
          className="w-32.5 min-w-0 border-0 bg-transparent p-0 font-[inherit] text-control text-fg-1 outline-none placeholder:text-fg-3"
        />
      </label>

      {listed.length > 0 && (
        <span data-active="" className={`${CONTROL} cursor-default pr-1`}>
          {`${String(listedCount)} ${listedCount === 1 ? "task" : "tasks"} from a quick answer`}
          <button
            type="button"
            aria-label="Remove the quick answer filter"
            onClick={() => {
              const { text, quick, assigneeIds, labelIds } = filters;
              onChange({ text, quick, assigneeIds, labelIds });
            }}
            className="control grid size-5 cursor-pointer place-items-center rounded-control border-0 bg-transparent text-fg-2"
          >
            <CloseIcon className="size-3" />
          </button>
        </span>
      )}

      {isFiltering(filters) && (
        <button
          type="button"
          aria-label="Clear filters"
          onClick={() => {
            onClear();
            // Clear goes with the filters it cleared, so focus moves to the empty title filter.
            textRef.current?.focus();
          }}
          className="control h-(--control-height-sm) cursor-pointer rounded-control border-0 bg-transparent px-2 text-control text-accent"
        >
          Clear
        </button>
      )}
    </div>
  );
}
