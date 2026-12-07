import { addDays } from "../../lib/dates";
import { POSITION_STEP } from "../../lib/position";
import type { TaskStatus } from "./data/types";

export interface SampleTask {
  title: string;
  status: TaskStatus;
  priority: "low" | "normal" | "high" | "urgent";
  /** Days from the day the sample is loaded; negative is in the past. Null for no date. */
  dueInDays: number | null;
  description: string | null;
}

/**
 * The sample board (D15): neutral product-team work, spread over the four columns, with every
 * card state on show: overdue, due today, due soon, later, no date, and all four priorities.
 */
export const SAMPLE_TASKS: readonly SampleTask[] = [
  {
    title: "Write the onboarding checklist for new teammates",
    status: "todo",
    priority: "high",
    dueInDays: 2,
    description: "Cover accounts, tools and who to ask about what in the first week.",
  },
  {
    title: "Collect feedback from the last planning review",
    status: "todo",
    priority: "normal",
    dueInDays: null,
    description: null,
  },
  {
    title: "Draft the quarterly roadmap summary",
    status: "todo",
    priority: "low",
    dueInDays: 14,
    description: "One page: what shipped, what moved, and what comes next.",
  },
  {
    title: "Prepare slides for the customer webinar",
    status: "in_progress",
    priority: "urgent",
    dueInDays: -1,
    description: "Keep it to twenty minutes and leave time for questions.",
  },
  {
    title: "Update the help article on exporting reports",
    status: "in_progress",
    priority: "normal",
    dueInDays: 0,
    description: null,
  },
  {
    title: "Tidy up unused project templates",
    status: "in_progress",
    priority: "low",
    dueInDays: null,
    description: null,
  },
  {
    title: "Review the new pricing page copy",
    status: "in_review",
    priority: "high",
    dueInDays: 1,
    description: "Check that every plan lists the same features in the same order.",
  },
  {
    title: "Check keyboard access on the settings screens",
    status: "in_review",
    priority: "normal",
    dueInDays: 6,
    description: null,
  },
  {
    title: "Set up the shared team calendar",
    status: "done",
    priority: "low",
    dueInDays: -3,
    description: null,
  },
  {
    title: "Fix the broken link in the welcome email",
    status: "done",
    priority: "high",
    dueInDays: -6,
    description: null,
  },
];

export interface SampleRow {
  id: string;
  title: string;
  status: TaskStatus;
  priority: string;
  due_date: string | null;
  description: string | null;
  position: number;
}

/** The sample tasks as rows to insert, dated from `today` ("YYYY-MM-DD"), each with a fresh id. */
export function sampleRows(today: string): SampleRow[] {
  const placed: Partial<Record<TaskStatus, number>> = {};
  return SAMPLE_TASKS.map((task) => {
    const order = (placed[task.status] ?? 0) + 1;
    placed[task.status] = order;
    return {
      id: crypto.randomUUID(),
      title: task.title,
      status: task.status,
      priority: task.priority,
      due_date: task.dueInDays === null ? null : addDays(today, task.dueInDays),
      description: task.description,
      position: order * POSITION_STEP,
    };
  });
}
