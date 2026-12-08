import { Dialog } from "@base-ui/react/dialog";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronRightIcon, SearchIcon } from "../../../components/icons";
import "../../../components/rim.css";
import "../../../components/surfaces.css";
import { StatusSquare } from "../../board/components/StatusSquare";
import { STATUSES } from "../../board/components/statuses";
import type { Task } from "../../board/data/types";
import type { Label } from "../../labels/types";
import {
  commandGroups,
  type CommandAction,
  type CommandDestination,
  type CommandItem,
} from "../commandItems";
import { quickAnswers, type QuickAnswer } from "../quickAnswers";
import { focusIsInAnotherDialog } from "../../../components/layerFocus";

interface CommandMenuProps {
  open: boolean;
  onClose: () => void;
  tasks: readonly Task[];
  today: string;
  labels: readonly Label[];
  taskLabels: ReadonlyMap<string, readonly string[]>;
  actions: readonly CommandAction[];
  destinations: readonly CommandDestination[];
  onOpenTask: (id: string) => void;
  /** A quick answer's "Show these tasks". */
  onShowTasks: (taskIds: string[]) => void;
}

/** The command menu: a dialog that keeps its state only while open. */
export function CommandMenu({ open, onClose, ...props }: CommandMenuProps) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {open && <MenuPanel onClose={onClose} {...props} />}
    </Dialog.Root>
  );
}

function ItemIcon({ item }: { item: CommandItem }) {
  const box = "grid w-4 flex-none place-items-center text-fg-2";
  if (item.kind === "task") {
    const status = STATUSES.find((info) => info.id === item.task.status);
    return <span className={box}>{status && <StatusSquare color={status.color} />}</span>;
  }
  if (item.kind === "answer") {
    return (
      <span aria-hidden="true" className={`${box} font-mono text-meta`}>
        ?
      </span>
    );
  }
  if (item.kind === "destination") {
    return (
      <span aria-hidden="true" className={box}>
        →
      </span>
    );
  }
  return (
    <span className={box}>
      <ChevronRightIcon />
    </span>
  );
}

function itemText(item: CommandItem): { label: string; hint?: string } {
  switch (item.kind) {
    case "action":
      return { label: item.action.label, hint: item.action.shortcut };
    case "answer":
      return { label: item.answer.question };
    case "task":
      return { label: item.task.title, hint: `PB-${String(item.task.number)}` };
    case "destination":
      return { label: item.destination.label, hint: "Page" };
  }
}

function MenuPanel({
  onClose,
  tasks,
  today,
  labels,
  taskLabels,
  actions,
  destinations,
  onOpenTask,
  onShowTasks,
}: Omit<CommandMenuProps, "open">) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [shown, setShown] = useState<QuickAnswer | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // What had focus when the menu opened, read before the search takes it.
  const [opener] = useState(() => document.activeElement);

  // Focus goes back to it as the menu goes, at once, so nothing returns it later over a layer
  // that opens next, such as the task the menu opened; a dialog that already holds focus keeps it.
  useEffect(() => {
    const popup = popupRef.current;
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected && !focusIsInAnotherDialog(popup)) {
        opener.focus();
      }
    };
  }, [opener]);
  const listId = useId();
  const optionId = useId();

  const answers = useMemo(
    () => quickAnswers({ tasks, today, labels, taskLabels }),
    [tasks, today, labels, taskLabels],
  );
  const groups = useMemo(
    () => commandGroups({ query, actions, answers, tasks, destinations }),
    [query, actions, answers, tasks, destinations],
  );
  const flat = groups.flatMap((group) => group.items);
  const current = flat.length ? Math.min(activeIndex, flat.length - 1) : -1;
  const domId = (index: number) => `${optionId}-${String(index)}`;

  useEffect(() => {
    if (current < 0) return;
    const element = document.getElementById(domId(current));
    // Not every environment can scroll; the list still works without it.
    if (typeof element?.scrollIntoView === "function") element.scrollIntoView({ block: "nearest" });
  });

  function run(item: CommandItem) {
    switch (item.kind) {
      case "answer":
        setShown(item.answer);
        return;
      case "action":
        item.action.run();
        break;
      case "task":
        onOpenTask(item.task.id);
        break;
      case "destination":
        item.destination.go();
        break;
    }
    onClose();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const count = flat.length;
    const move = (index: number) => {
      event.preventDefault();
      if (count) setActiveIndex(((index % count) + count) % count);
    };
    switch (event.key) {
      case "ArrowDown":
        move(current + 1);
        return;
      case "ArrowUp":
        move(current - 1);
        return;
      case "Home":
        move(0);
        return;
      case "End":
        move(count - 1);
        return;
      case "Enter": {
        event.preventDefault();
        const item = flat[current];
        if (item) run(item);
        return;
      }
      case "Escape":
        // The answer first, then the query; only an empty menu closes.
        if (!shown && !query) return;
        event.preventDefault();
        event.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        if (shown) setShown(null);
        else setQuery("");
        setActiveIndex(0);
    }
  }

  /** Where each group's options start in the one list the arrows move through. */
  const starts = groups.map((_, groupIndex) =>
    groups.slice(0, groupIndex).reduce((sum, group) => sum + group.items.length, 0),
  );

  return (
    <Dialog.Portal>
      <Dialog.Backdrop className="fixed inset-0 z-50 bg-scrim transition-opacity duration-(--duration-popover) data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <Dialog.Popup
        ref={popupRef}
        aria-label="Command menu"
        initialFocus={inputRef}
        // The panel returns focus itself as it goes; see its unmount effect.
        finalFocus={false}
        // On a phone the keyboard shortens the page; the results give way so the menu still fits.
        className="surface-float rim-sweep fixed top-(--command-top) left-1/2 z-50 flex max-md:max-h-[calc(100dvh_-_var(--command-top)_-_var(--command-inset))] w-[min(var(--command-width),calc(100%_-_2_*_var(--command-inset)))] -translate-x-1/2 flex-col overflow-hidden rounded-float text-fg-1 transition-[opacity,translate] duration-(--duration-popover) ease-out data-ending-style:opacity-0 data-starting-style:translate-y-(--rise-popover) data-starting-style:opacity-0"
      >
        <div className="field-focus-inset flex h-(--command-search-height) flex-none items-center gap-2.5 border-b border-(--divider-float) px-4">
          <SearchIcon className="flex-none text-fg-2" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={current >= 0 ? domId(current) : undefined}
            aria-label="Search tasks or run a command"
            placeholder="Search tasks or run a command"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
              setShown(null);
            }}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 border-0 bg-transparent p-0 font-[inherit] text-(length:--text-command) pointer-coarse:self-stretch text-fg-1 outline-none placeholder:text-fg-3"
          />
          <Dialog.Close
            aria-label="Esc, close command menu"
            className="control cursor-pointer rounded-(--label-radius) border-0 bg-(--control-fill) px-1.5 py-0.5 font-mono text-key text-fg-2"
          >
            esc
          </Dialog.Close>
        </div>

        {shown && (
          <div
            role="status"
            className="mx-2 mt-2 flex flex-col gap-2 rounded-card bg-well px-3.5 py-3 shadow-(--well-shadow)"
          >
            <span className="text-control text-fg-2">{shown.question}</span>
            <p className="m-0 text-(length:--text-command-answer) leading-normal text-fg-1">
              {shown.answer}
            </p>
            {shown.taskIds.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onShowTasks(shown.taskIds);
                  onClose();
                }}
                className="control h-(--control-height-sm) cursor-pointer self-start rounded-control border-0 bg-(--control-fill) px-2.5 text-control text-fg-1"
              >
                Show these tasks
              </button>
            )}
          </div>
        )}

        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Results"
          className="max-h-(--command-list-height) min-h-0 overflow-y-auto overscroll-contain p-1.5"
        >
          {groups.map((group, groupIndex) => {
            const headingId = `${listId}-${group.name.replace(/\s+/g, "-")}`;
            return (
              <div key={group.name} role="group" aria-labelledby={headingId}>
                <div
                  id={headingId}
                  role="presentation"
                  className="px-2.5 pt-2 pb-1 text-meta text-fg-3"
                >
                  {group.name}
                </div>
                {group.items.map((item, itemIndex) => {
                  const position = (starts[groupIndex] ?? 0) + itemIndex;
                  const selected = position === current;
                  const { label, hint } = itemText(item);
                  return (
                    <div
                      key={item.id}
                      id={domId(position)}
                      role="option"
                      aria-selected={selected}
                      onPointerMove={() => {
                        if (!selected) setActiveIndex(position);
                      }}
                      onClick={() => {
                        run(item);
                      }}
                      className={`flex h-9 cursor-pointer pointer-coarse:h-(--target-touch) items-center gap-2.5 rounded-control px-2.5 text-body ${selected ? "bg-(--option-active)" : ""}`}
                    >
                      <ItemIcon item={item} />
                      <span className="min-w-0 flex-1 truncate">{label}</span>
                      {hint && (
                        <span
                          aria-hidden="true"
                          className="font-mono text-(length:--text-key) text-fg-3"
                        >
                          {hint}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {flat.length === 0 && (
            <p className="m-0 px-2.5 py-4.5 text-control text-fg-2">
              No results for “{query.trim()}”
            </p>
          )}
        </div>

        <div
          aria-hidden="true"
          className="flex h-9 flex-none items-center gap-3.5 border-t border-(--divider-float) px-4 text-meta text-fg-3"
        >
          <span>↑↓ to move</span>
          <span>↵ to run</span>
          <span>esc to close</span>
        </div>
      </Dialog.Popup>
    </Dialog.Portal>
  );
}
