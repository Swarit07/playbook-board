import type { Task } from "../board/data/types";
import { searchTasks } from "./commandSearch";
import type { QuickAnswer } from "./quickAnswers";

export interface CommandAction {
  id: string;
  label: string;
  shortcut?: string;
  run: () => void;
}

export interface CommandDestination {
  id: string;
  label: string;
  go: () => void;
}

export type CommandItem =
  | { kind: "action"; id: string; action: CommandAction }
  | { kind: "answer"; id: string; answer: QuickAnswer }
  | { kind: "task"; id: string; task: Task }
  | { kind: "destination"; id: string; destination: CommandDestination };

export interface CommandGroup {
  name: "Actions" | "Quick answers" | "Tasks" | "Go to";
  items: CommandItem[];
}

/** Tasks the menu lists, as the mockup shows six. */
export const TASK_RESULTS = 6;

const includes = (text: string, query: string) =>
  text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());

/** The menu's groups for a query, empty groups left out, in the design system's order. */
export function commandGroups(input: {
  query: string;
  actions: readonly CommandAction[];
  answers: readonly QuickAnswer[];
  tasks: readonly Task[];
  destinations: readonly CommandDestination[];
}): CommandGroup[] {
  const { query, actions, answers, tasks, destinations } = input;
  const groups: CommandGroup[] = [
    {
      name: "Actions",
      items: actions
        .filter((action) => includes(action.label, query))
        .map((action) => ({ kind: "action", id: `action-${action.id}`, action })),
    },
    {
      name: "Quick answers",
      items: answers
        .filter((answer) => includes(answer.question, query))
        .map((answer) => ({ kind: "answer", id: `answer-${answer.id}`, answer })),
    },
    {
      name: "Tasks",
      items: searchTasks(tasks, query, TASK_RESULTS).map((task) => ({
        kind: "task",
        id: `task-${task.id}`,
        task,
      })),
    },
    {
      name: "Go to",
      items: destinations
        .filter((destination) => includes(destination.label, query))
        .map((destination) => ({ kind: "destination", id: `go-${destination.id}`, destination })),
    },
  ];
  return groups.filter((group) => group.items.length > 0);
}
