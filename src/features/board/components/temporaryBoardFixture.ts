import { useEffect, useState } from "react";
import type { Task, TaskStatus } from "./statuses";

/*
 * TEMPORARY. Local, in-memory tasks so the board can be seen and tested before it is wired
 * to the database. Delete this file when the board reads real tasks.
 */

/** Long enough to see the skeleton, short enough not to annoy. */
export const FIXTURE_LOAD_DELAY_MS = 600;

const seed: [TaskStatus, string, string][] = [
  ["todo", "Write onboarding checklist", "normal"],
  ["todo", "Draft release notes for the next update", "low"],
  ["todo", "Interview three customers about reporting", "high"],
  ["in_progress", "Redesign the settings page", "urgent"],
  ["in_progress", "Add CSV export to reports", "normal"],
  ["in_review", "Update pricing page copy", "high"],
  ["done", "Set up the team calendar", "low"],
  ["done", "Fix the broken sign-up email link", "high"],
];

function fixtureTasks(): Task[] {
  const perColumn: Partial<Record<TaskStatus, number>> = {};
  return seed.map(([status, title, priority], index) => {
    const order = (perColumn[status] ?? 0) + 1;
    perColumn[status] = order;
    return {
      id: `fixture-${String(index + 1)}`,
      number: index + 1,
      title,
      status,
      priority,
      position: order * 1000,
      description: null,
      due_date: null,
      created_at: "2026-12-01T09:00:00Z",
      updated_at: "2026-12-01T09:00:00Z",
      user_id: "fixture",
    };
  });
}

export function useTemporaryBoardFixture() {
  const [tasks, setTasks] = useState<Task[]>(fixtureTasks);
  const [isPending, setPending] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPending(false);
    }, FIXTURE_LOAD_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  return {
    tasks,
    isPending,
    onCreate: (status: TaskStatus) => {
      setTasks((all) => {
        const last = Math.max(0, ...all.filter((t) => t.status === status).map((t) => t.position));
        const number = Math.max(0, ...all.map((t) => t.number)) + 1;
        const now = new Date().toISOString();
        const task: Task = {
          id: `fixture-${String(number)}`,
          number,
          title: "Untitled task",
          status,
          priority: "normal",
          position: last + 1000,
          description: null,
          due_date: null,
          created_at: now,
          updated_at: now,
          user_id: "fixture",
        };
        return [...all, task];
      });
    },
    onMove: (id: string, status: TaskStatus, position: number) => {
      setTasks((all) => all.map((t) => (t.id === id ? { ...t, status, position } : t)));
    },
    /** The task drawer comes later. */
    onOpen: (): void => undefined,
  };
}
