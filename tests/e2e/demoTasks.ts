import type { SeedTask } from "./tasksBackend.ts";

/**
 * A small board for the drag, keyboard and drawer specs: three To Do, two In Progress, one In
 * Review, two Done. One task has a due date.
 */
export const DEMO_TASKS: SeedTask[] = [
  { status: "todo", title: "Write onboarding checklist", priority: "normal", position: 1000 },
  { status: "todo", title: "Draft release notes", priority: "low", position: 2000 },
  {
    status: "todo",
    title: "Plan customer interviews",
    priority: "high",
    position: 3000,
    due_date: "2026-12-24",
  },
  {
    status: "in_progress",
    title: "Redesign the settings page",
    priority: "urgent",
    position: 1000,
  },
  { status: "in_progress", title: "Add CSV export to reports", priority: "normal", position: 2000 },
  { status: "in_review", title: "Update pricing page copy", priority: "high", position: 1000 },
  { status: "done", title: "Set up the team calendar", priority: "low", position: 1000 },
  { status: "done", title: "Fix the broken sign-up email link", priority: "high", position: 2000 },
];
