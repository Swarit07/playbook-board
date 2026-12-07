import { useEffect, useMemo } from "react";
import { useLocation, useNavigate } from "react-router";
import { useBoardPeople } from "../features/board/boardPeople";
import { useCreateTask } from "../features/board/data/useCreateTask";
import { useLoadSampleBoard } from "../features/board/data/useLoadSampleBoard";
import { useTasks } from "../features/board/data/useTasks";
import { openTaskTarget } from "../features/board/useOpenTask";
import type { CommandAction, CommandDestination } from "../features/command/commandItems";
import { CommandMenu } from "../features/command/components/CommandMenu";
import { todayLocal } from "../lib/dates";
import {
  filtersFromSearch,
  filtersToSearch,
  isFiltering,
  NO_FILTERS,
  type BoardFilters,
} from "../lib/filters";

const BOARD = "/";

interface CommandHostProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The sidebar's collapse, offered as an action where the sidebar can collapse. */
  sidebar: { collapsed: boolean; toggle: () => void } | null;
}

/** Whether a key press is going into something the person is typing in. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/**
 * The command menu, mounted once inside the chrome for every route once a guest session exists.
 * Cmd or Ctrl + K opens and closes it, except while typing in a field. Its actions and tasks act
 * on the board, going to it first from another page; filters and the open task stay in the URL.
 */
export function CommandHost({ open, onOpenChange, sidebar }: CommandHostProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { tasks, isPending, error } = useTasks();
  const createTask = useCreateTask();
  const sample = useLoadSampleBoard();
  const people = useBoardPeople();
  const today = todayLocal();
  const onBoard = location.pathname === BOARD;
  const filters = useMemo(
    () => (onBoard ? filtersFromSearch(new URLSearchParams(location.search)) : NO_FILTERS),
    [onBoard, location.search],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (event.altKey || event.shiftKey || isTyping(event.target)) return;
      event.preventDefault();
      onOpenChange(!open);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onOpenChange]);

  const actions = useMemo(() => {
    /** The board's URL, with the current filters when already on it. */
    const boardParams = () => new URLSearchParams(onBoard ? location.search : "");

    /** Opens a task's drawer on the board, the way opening a card does. */
    const showTask = (id: string, created = false) => {
      const target = openTaskTarget(
        boardParams(),
        onBoard ? location.state : null,
        id,
        created ? { createdTask: id } : {},
      );
      void navigate(
        { pathname: BOARD, search: `?${target.search.toString()}` },
        { replace: target.replace, state: target.state },
      );
    };

    /**
     * Applies filters to the board. Over an open task it replaces that entry with the board
     * without the task. When the app pushed that entry by opening the task, this is as if the
     * drawer had been closed first: Back undoes the filters and does not reopen the drawer. When
     * the task came from a shared link, the link's own entry is replaced, and Back goes to the
     * entry before it.
     */
    const setFilters = (next: BoardFilters) => {
      const params = filtersToSearch(next, boardParams());
      const overTask = params.has("task");
      params.delete("task");
      const search = params.toString();
      void navigate({ pathname: BOARD, search: search ? `?${search}` : "" }, { replace: overTask });
    };

    const list: CommandAction[] = [
      {
        id: "new-task",
        label: "New task",
        run: () => {
          const { id } = createTask({ status: "todo" });
          showTask(id, true);
        },
      },
    ];
    const emptyBoard = !isPending && error === null && tasks.length === 0;
    if (emptyBoard) {
      list.push({
        id: "load-sample",
        label: "Load sample board",
        run: () => {
          sample.load();
          if (!onBoard) void navigate(BOARD);
        },
      });
    }
    if (filters.quick !== "urgent_high") {
      list.push({
        id: "urgent-high",
        label: "Show urgent and high tasks",
        run: () => {
          setFilters({ ...filters, quick: "urgent_high" });
        },
      });
    }
    if (isFiltering(filters)) {
      list.push({
        id: "clear-filters",
        label: "Clear filters",
        run: () => {
          setFilters(NO_FILTERS);
        },
      });
    }
    if (sidebar) {
      list.push({
        id: "sidebar",
        label: sidebar.collapsed ? "Expand sidebar" : "Collapse sidebar",
        run: sidebar.toggle,
      });
    }
    /** A quick answer's tasks, in place of every other filter, as a new history entry. */
    const showTasks = (taskIds: string[]) => {
      setFilters({ ...NO_FILTERS, taskIds });
    };
    return { list, showTask, showTasks };
  }, [
    onBoard,
    location.search,
    location.state,
    navigate,
    createTask,
    isPending,
    error,
    tasks.length,
    sample,
    filters,
    sidebar,
  ]);

  const destinations: CommandDestination[] = useMemo(
    () => [
      {
        id: "board",
        label: "Board",
        go: () => {
          void navigate(BOARD);
        },
      },
      {
        id: "insights",
        label: "Insights",
        go: () => {
          void navigate("/insights");
        },
      },
    ],
    [navigate],
  );

  return (
    <CommandMenu
      open={open}
      onClose={() => {
        onOpenChange(false);
      }}
      tasks={tasks}
      today={today}
      labels={people.labels}
      taskLabels={people.taskLabels}
      actions={actions.list}
      destinations={destinations}
      onOpenTask={(id) => {
        actions.showTask(id);
      }}
      onShowTasks={(taskIds) => {
        actions.showTasks(taskIds);
      }}
    />
  );
}
