import type { Label } from "../labels/types";
import type { Member } from "../team/types";

/** Team members, labels, and which of them each task has, as the board and Insights read them. */
export interface BoardPeople {
  members: readonly Member[];
  labels: readonly Label[];
  /** Task id to assignee (member) ids. */
  taskAssignees: ReadonlyMap<string, readonly string[]>;
  /** Task id to label ids. */
  taskLabels: ReadonlyMap<string, readonly string[]>;
}

const NONE: BoardPeople = {
  members: [],
  labels: [],
  taskAssignees: new Map(),
  taskLabels: new Map(),
};

/**
 * The one place the board and Insights get members, labels and their links to tasks. Until their
 * data hooks land this answers empty, so the assignee and label filters, the label panes and the
 * label answers have nothing to show; swap the real hooks in here and every reader follows.
 */
export function useBoardPeople(): BoardPeople {
  return NONE;
}
