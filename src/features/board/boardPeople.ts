import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo } from "react";
import { queryKeys } from "../../lib/queryKeys";
import { useLabels, useTaskLabels } from "../labels/data/useLabels";
import type { Label } from "../labels/types";
import { useMembers, useTaskAssignees } from "../team/data/useMembers";
import type { SubtaskProgress } from "../task/data/useSubtasks";
import type { Member } from "../team/types";

/** Team members, labels, and which of them each task has, as the board and Insights read them. */
export interface BoardPeople {
  members: readonly Member[];
  labels: readonly Label[];
  /** Task id to assignee (member) ids. */
  taskAssignees: ReadonlyMap<string, readonly string[]>;
  /** Task id to label ids. */
  taskLabels: ReadonlyMap<string, readonly string[]>;
  /**
   * Whether all four have loaded. Until then nothing about a task's people is known, and the
   * pickers cannot change them.
   */
  ready: boolean;
  /** Set when one of the four could not load and there is nothing to show for it. */
  loadFailed: boolean;
  /** Loads again the ones that failed. */
  reload: () => void;
}

/** Said once, on the board and in the drawer, when the team or labels could not load. */
export const PEOPLE_LOAD_FAILED = "Could not load your team and labels.";

const KEYS = [
  queryKeys.members(),
  queryKeys.labels(),
  queryKeys.taskAssignees(),
  queryKeys.taskLabels(),
] as const;

/**
 * The one place the board, the drawer, Insights and the command menu get members, labels and
 * their links to tasks. A list that failed to load reads as empty, so the board keeps working.
 */
export function useBoardPeople(): BoardPeople {
  const client = useQueryClient();
  const { members, error: membersError, reload: reloadMembers } = useMembers();
  const { labels, error: labelsError, reload: reloadLabels } = useLabels();
  const { assignees, error: assigneesError, reload: reloadAssignees } = useTaskAssignees();
  const { taskLabels, error: taskLabelsError, reload: reloadTaskLabels } = useTaskLabels();

  // Each hook above re-renders this one when its list changes, so reading the cache here is current.
  const loaded = KEYS.map((key) => client.getQueryData(key) !== undefined);
  const ready = loaded.every(Boolean);
  const failed = [membersError, labelsError, assigneesError, taskLabelsError].map(
    (error, index) => error !== null && !loaded[index],
  );
  const loadFailed = failed.some(Boolean);

  const reload = useCallback(() => {
    for (const [index, reloadOne] of [
      reloadMembers,
      reloadLabels,
      reloadAssignees,
      reloadTaskLabels,
    ].entries()) {
      if (client.getQueryData(KEYS[index] ?? []) === undefined) void reloadOne();
    }
  }, [client, reloadMembers, reloadLabels, reloadAssignees, reloadTaskLabels]);

  return useMemo(
    () => ({ members, labels, taskAssignees: assignees, taskLabels, ready, loadFailed, reload }),
    [members, labels, assignees, taskLabels, ready, loadFailed, reload],
  );
}

/** What a card shows beyond its task row: its people, in list order, and its subtask count. */
export interface CardExtras {
  assignees: readonly Member[];
  labels: readonly Label[];
  /** Done and total, or null when the task has none or the subtasks have not loaded. */
  subtaskCount: SubtaskProgress | null;
}

export type CardExtrasOf = (taskId: string) => CardExtras;

const NOTHING: CardExtras = { assignees: [], labels: [], subtaskCount: null };

/**
 * Each card's extras, given by the board page to every card under it, the drag overlay included.
 * The function changes only when what it reads does, so a refetch that brings nothing new
 * re-renders no card.
 */
export const CardExtrasContext = createContext<CardExtrasOf>(() => NOTHING);

/** A task's extras for its card. */
export const useCardExtras = (taskId: string) => useContext(CardExtrasContext)(taskId);

/** The card resolver for a board's people and subtask counts. */
export function useCardExtrasOf(
  people: BoardPeople,
  subtaskCounts: ReadonlyMap<string, SubtaskProgress>,
): CardExtrasOf {
  const { members, labels, taskAssignees, taskLabels } = people;
  return useMemo(() => {
    const pick = <T extends { id: string }>(rows: readonly T[], ids: readonly string[] = []) =>
      ids.length === 0 ? [] : rows.filter((row) => ids.includes(row.id));
    return (taskId) => {
      const assigneeIds = taskAssignees.get(taskId);
      const labelIds = taskLabels.get(taskId);
      const subtaskCount = subtaskCounts.get(taskId) ?? null;
      if (!assigneeIds && !labelIds && !subtaskCount) return NOTHING;
      return {
        assignees: pick(members, assigneeIds),
        labels: pick(labels, labelIds),
        subtaskCount,
      };
    };
  }, [members, labels, taskAssignees, taskLabels, subtaskCounts]);
}
