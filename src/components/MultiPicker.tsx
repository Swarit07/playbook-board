import { Combobox } from "@base-ui/react/combobox";
import { useMemo, useState, type ReactNode } from "react";
import { checkName } from "../lib/names";
import { UNSAVABLE_TEXT } from "../lib/storable";
import { CheckIcon, PlusIcon } from "./icons";

export interface PickerEntry {
  id: string;
  name: string;
}

/** A row of the list: an entry, or the offer to create one from the search. */
type Row<T extends PickerEntry> =
  { kind: "entry"; id: string; entry: T } | { kind: "create"; id: string; name: string };

interface MultiPickerProps<T extends PickerEntry> {
  /** Names the trigger, the popup and the search, such as "Assignees". */
  label: string;
  entries: readonly T[];
  selectedIds: readonly string[];
  onChange: (ids: string[]) => void;
  /**
   * Creates an entry from the search; the caller also adds it to the selection. Without it the
   * picker only chooses, and offers no create row.
   */
  onCreate?: (name: string) => void;
  /** Longest name the database accepts, for the inline create. */
  maxName?: number;
  /** The trigger's contents with nothing chosen. */
  emptyValue?: ReactNode;
  /** Replaces the trigger's look, such as a filter control's; `data-active` marks a choice. */
  triggerClassName?: string;
  /** The trigger's contents for the chosen entries. */
  renderValue: (selected: readonly T[]) => ReactNode;
  /** An entry's look in the list, its name included. */
  renderEntry: (entry: T) => ReactNode;
  /** Said when there is nothing to choose from yet. */
  emptyText: string;
  searchPlaceholder: string;
  /**
   * Why the picker cannot be used yet, if it cannot: the trigger is disabled, says so in its
   * name and in words on it, and stays in the accessibility tree.
   */
  status?: "loading" | "unavailable";
}

const STATUS_WORDS = { loading: "Loading…", unavailable: "Unavailable" } as const;

const matches = (name: string, query: string) =>
  name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());

/**
 * A searchable multi-select in a popup. Enter or a click toggles an entry, and the popup stays
 * open for more. When the search matches no
 * name, in any case, the one row offers to create it.
 * Chosen entries carry a check and `aria-selected`, never color alone. Escape closes and
 * returns focus to the trigger.
 */
export function MultiPicker<T extends PickerEntry>({
  label,
  entries,
  selectedIds,
  onChange,
  onCreate,
  maxName = Number.POSITIVE_INFINITY,
  emptyValue = <span className="text-fg-3">None</span>,
  triggerClassName = "control flex min-h-(--control-height-sm) max-w-full min-w-0 cursor-pointer flex-wrap items-center gap-1 justify-self-start rounded-control border-0 bg-transparent px-1.5 py-1 text-left text-control text-fg-1",
  renderValue,
  renderEntry,
  emptyText,
  searchPlaceholder,
  status,
}: MultiPickerProps<T>) {
  const [query, setQuery] = useState("");
  const trimmed = query.trim();

  const selected = useMemo(
    () => entries.filter((entry) => selectedIds.includes(entry.id)),
    [entries, selectedIds],
  );
  const found = useMemo(
    () => entries.filter((entry) => matches(entry.name, query)),
    [entries, query],
  );
  const canCreate = onCreate !== undefined && trimmed !== "" && found.length === 0;
  const nameCheck = canCreate ? checkName(trimmed, maxName) : null;
  /** Why the typed name cannot be created, said in its row instead of "Create", or null. */
  const refusal =
    nameCheck && !nameCheck.ok
      ? nameCheck.error === UNSAVABLE_TEXT
        ? UNSAVABLE_TEXT
        : `Names are up to ${String(maxName)} characters`
      : null;

  const rows: Row<T>[] = found.map((entry) => ({ kind: "entry", id: entry.id, entry }));
  if (canCreate) rows.push({ kind: "create", id: `create:${trimmed}`, name: trimmed });
  const chosen = rows.filter((row) => row.kind === "entry" && selectedIds.includes(row.id));

  const names = selected.map((entry) => entry.name).join(", ");

  return (
    <Combobox.Root<Row<T>, true>
      multiple
      disabled={status !== undefined}
      items={rows}
      filter={null}
      value={chosen}
      isItemEqualToValue={(item, value) => item.id === value.id}
      itemToStringLabel={(row) => (row.kind === "entry" ? row.entry.name : row.name)}
      inputValue={query}
      onInputValueChange={(value, details) => {
        // Keep the search while picking several from one query.
        if (details.isItemPress) {
          details.cancel();
          return;
        }
        setQuery(value);
      }}
      onOpenChange={(open) => {
        if (!open) setQuery("");
      }}
      onValueChange={(next) => {
        const create = next.find((row) => row.kind === "create");
        if (create) {
          if (refusal === null) onCreate?.(create.name);
          setQuery("");
          return;
        }
        // Rows hidden by the search stay chosen.
        const hidden = selectedIds.filter((id) => !rows.some((row) => row.id === id));
        onChange([...hidden, ...next.map((row) => row.id)]);
      }}
    >
      <Combobox.Trigger
        aria-label={`${label}: ${status ?? (names || "none")}`}
        data-active={selected.length > 0 && !status ? "" : undefined}
        className={`${triggerClassName} disabled:cursor-default`}
      >
        {status ? (
          <span className="text-fg-3">{STATUS_WORDS[status]}</span>
        ) : selected.length > 0 ? (
          renderValue(selected)
        ) : (
          emptyValue
        )}
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={6} align="start" className="z-50">
          <Combobox.Popup
            aria-label={label}
            className="surface-float flex w-64 max-w-(--available-width) flex-col gap-1 rounded-card p-1 outline-none origin-(--transform-origin) transition-[opacity,scale] duration-(--duration-popover) ease-out data-ending-style:scale-(--scale-popover) data-ending-style:opacity-0 data-starting-style:scale-(--scale-popover) data-starting-style:opacity-0"
          >
            <Combobox.Input
              aria-label={`Search ${label.toLocaleLowerCase()}`}
              placeholder={searchPlaceholder}
              className="h-(--control-height) w-full min-w-0 pointer-coarse:h-(--target-touch) rounded-control border border-transparent bg-well px-2.5 font-[inherit] text-control text-fg-1 placeholder:text-fg-3 outline-offset-(--focus-ring-offset) focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-(--focus-ring-color) focus-visible:outline-solid"
            />
            {entries.length === 0 && !trimmed && (
              <p className="m-0 px-2.5 py-2 text-meta text-fg-2">{emptyText}</p>
            )}
            {entries.length > 0 && trimmed && found.length === 0 && (
              <p className="m-0 px-2.5 py-2 text-meta text-fg-2">No matches.</p>
            )}
            <Combobox.List className="flex max-h-64 flex-col overflow-y-auto overscroll-contain empty:hidden">
              {(row: Row<T>) =>
                row.kind === "entry" ? (
                  <Combobox.Item
                    key={row.id}
                    value={row}
                    className="flex min-h-(--control-height) cursor-pointer pointer-coarse:min-h-(--target-touch) items-center gap-2 rounded-control px-2.5 text-control text-fg-1 outline-none select-none data-highlighted:bg-(--control-hover)"
                  >
                    {renderEntry(row.entry)}
                    <Combobox.ItemIndicator className="ml-auto flex text-accent">
                      <CheckIcon />
                    </Combobox.ItemIndicator>
                  </Combobox.Item>
                ) : (
                  <Combobox.Item
                    key={row.id}
                    value={row}
                    disabled={refusal !== null}
                    className="flex min-h-(--control-height) cursor-pointer pointer-coarse:min-h-(--target-touch) items-center gap-2 rounded-control px-2.5 text-control text-fg-1 outline-none select-none data-disabled:cursor-default data-disabled:text-fg-3 data-highlighted:bg-(--control-hover)"
                  >
                    <PlusIcon className="flex-none text-fg-2" />
                    <span className={refusal ? "min-w-0" : "min-w-0 truncate"}>
                      {refusal ?? `Create "${row.name}"`}
                    </span>
                  </Combobox.Item>
                )
              }
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
