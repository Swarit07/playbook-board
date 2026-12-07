import { dueUrgency, formatDay } from "../../lib/dates";
import { boardSummary } from "../../lib/summary";
import { priorityOf } from "../board/components/statuses";
import type { Task } from "../board/data/types";
import type { Label } from "../labels/types";
import { nextUp } from "../summary/nextUp";

export interface QuickAnswer {
  id: string;
  question: string;
  /** Complete sentences, plain text. */
  answer: string;
  /** The tasks the answer is about, for "show these". */
  taskIds: string[];
}

interface QuickAnswerInput {
  tasks: readonly Task[];
  today: string;
  /** Not used by today's questions; part of the input so new ones can count labels. */
  labels: readonly Label[];
  taskLabels: ReadonlyMap<string, readonly string[]>;
}

/** Tasks named in one answer before "and N more". */
const LISTED = 5;
/** "What should I do next?" lists this many, as the mockup plans three. */
const NEXT_COUNT = 3;

const tasksWord = (count: number) => `${String(count)} ${count === 1 ? "task" : "tasks"}`;
const isAre = (count: number) => (count === 1 ? "is" : "are");
const keyTitle = (task: Task) => `PB-${String(task.number)} ${task.title}`;

/** "a, b and c", or "a; b; c; and 2 more" past the cut. Parts may contain commas. */
function listOf(parts: string[]): string {
  const shown = parts.slice(0, LISTED);
  const more = parts.length - shown.length;
  const separator = shown.some((part) => part.includes(",")) || more > 0 ? "; " : ", ";
  if (more > 0) return `${shown.join(separator)}; and ${String(more)} more`;
  if (shown.length <= 1) return shown.join("");
  return `${shown.slice(0, -1).join(separator)} and ${shown.at(-1) ?? ""}`;
}

const byPosition = (a: Task, b: Task) => a.position - b.position;

/**
 * The command menu's fixed questions, answered from the tasks given. Totals come from
 * boardSummary and the order of work from nextUp, so an answer always agrees with the board.
 * Nothing here calls a model: the questions are fixed and computed in the browser.
 */
export function quickAnswers({ tasks, today }: QuickAnswerInput): QuickAnswer[] {
  const year = Number(today.slice(0, 4));
  const day = (date: string) => formatDay(date, year);
  const summary = boardSummary(tasks, today);
  const count = (status: string) => tasks.filter((task) => task.status === status).length;

  const describe = (task: Task) => {
    const parts = [keyTitle(task), priorityOf(task.priority).name];
    if (task.due_date) {
      parts.push(
        dueUrgency(task.due_date, today, task.status === "done") === "overdue"
          ? `overdue since ${day(task.due_date)}`
          : `due ${day(task.due_date)}`,
      );
    }
    return parts.join(", ");
  };

  const top = nextUp(tasks, 1).rows[0];
  const summaryAnswer =
    summary.total === 0
      ? "The board is empty."
      : `${tasksWord(summary.total)}: ${String(count("todo"))} to do, ${String(count("in_progress"))} in progress, ${String(count("in_review"))} in review, ${String(summary.done)} done (${String(summary.percentComplete)}% complete).` +
        (top ? ` Most pressing: ${describe(top)}.` : "");

  const review = tasks.filter((task) => task.status === "in_review").sort(byPosition);
  const reviewAnswer =
    review.length === 0
      ? "Nothing is waiting on review."
      : `${tasksWord(review.length)} ${isAre(review.length)} waiting on review: ${listOf(review.map(keyTitle))}.`;

  const next = nextUp(tasks, NEXT_COUNT).rows;
  const nextAnswer =
    next.length === 0
      ? summary.total === 0
        ? "Nothing is open."
        : "Nothing is open. Every task is done."
      : `Next: ${next.map((task, index) => `${String(index + 1)}. ${describe(task)}.`).join(" ")}`;

  const overdue = tasks
    .filter(
      (task) =>
        task.due_date !== null &&
        dueUrgency(task.due_date, today, task.status === "done") === "overdue",
    )
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? "") || a.number - b.number);
  const overdueAnswer =
    overdue.length === 0
      ? "Nothing is overdue."
      : `${tasksWord(overdue.length)} ${isAre(overdue.length)} overdue: ${listOf(overdue.map((task) => `${keyTitle(task)}, due ${day(task.due_date ?? today)}`))}.`;

  return [
    {
      id: "summary",
      question: "Summarize the board",
      answer: summaryAnswer,
      taskIds: top ? [top.id] : [],
    },
    {
      id: "review",
      question: "What is waiting on review?",
      answer: reviewAnswer,
      taskIds: review.map((task) => task.id),
    },
    {
      id: "next",
      question: "What should I do next?",
      answer: nextAnswer,
      taskIds: next.map((task) => task.id),
    },
    {
      id: "overdue",
      question: "What is overdue?",
      answer: overdueAnswer,
      taskIds: overdue.map((task) => task.id),
    },
  ];
}
