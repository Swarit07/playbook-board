import { queryKeys } from "../../../lib/queryKeys";
import { useJoinWrites, type JoinConfig, type JoinWrites } from "../../team/data/joinWrites";
import {
  useNamedRowWrites,
  type NamedRowConfig,
  type NamedRowWrites,
} from "../../team/data/namedRowWrites";
import { labelNameSchema, newLabelSchema } from "../../team/data/schemas";
import { TOO_MANY_ASSIGNMENTS, useJoinMap, useList } from "../../team/data/useList";
import type { Label } from "../types";
import {
  deleteLabel,
  deleteTaskLabels,
  fetchLabels,
  fetchTaskLabels,
  insertLabel,
  readLabel,
  updateLabel,
  upsertTaskLabels,
} from "./api";

const NO_LABELS: Label[] = [];

/** Said when the board has more labels than one read loads. */
export const TOO_MANY_LABELS = "This board has more labels than can be loaded.";

/** The guest's labels, oldest first. */
export function useLabels() {
  const { data, ...state } = useList(queryKeys.labels(), fetchLabels, TOO_MANY_LABELS);
  return { labels: data ?? NO_LABELS, ...state };
}

/** Each task's label ids. */
export function useTaskLabels() {
  const { data, ...state } = useList(queryKeys.taskLabels(), fetchTaskLabels, TOO_MANY_ASSIGNMENTS);
  return { taskLabels: useJoinMap(data), ...state };
}

const GONE = "This label no longer exists.";

const LABELS: NamedRowConfig = {
  kind: "labels",
  listKey: queryKeys.labels(),
  joinKey: queryKeys.taskLabels(),
  newRow: newLabelSchema,
  name: labelNameSchema,
  uniqueNames: true,
  copy: {
    add: { failed: "Could not create the label.", gone: GONE },
    rename: { failed: "Could not rename the label.", gone: GONE },
    recolor: { failed: "Could not change the label's color.", gone: GONE },
    remove: { failed: "Could not delete the label.", gone: GONE },
  },
  api: { insert: insertLabel, update: updateLabel, remove: deleteLabel, read: readLabel },
};

/**
 * Create, rename, recolor and delete labels. A name already used, ignoring case, is refused
 * before anything is sent (create returns null, rename false). Deleting a label also takes it
 * off every task.
 */
export function useLabelWrites(): NamedRowWrites {
  return useNamedRowWrites(LABELS);
}

const TASK_LABELS: JoinConfig = {
  kind: "task-labels",
  listKind: "labels",
  joinKey: queryKeys.taskLabels(),
  listKey: queryKeys.labels(),
  newRow: newLabelSchema,
  uniqueNames: true,
  copy: {
    set: {
      failed: "Could not save all of the label changes.",
      gone: "A label in this change no longer exists, so it was not fully saved.",
    },
    create: {
      failed: "Could not create the label.",
      gone: "A label in this change no longer exists, so it was not fully saved.",
    },
    attach: {
      failed: "Could not add the new label to the task.",
      gone: "A label in this change no longer exists, so it was not fully saved.",
    },
  },
  api: {
    remove: deleteTaskLabels,
    add: upsertTaskLabels,
    insertRow: insertLabel,
  },
};

/** Set a task's labels, and create a label straight onto a task. */
export function useTaskLabelWrites(): JoinWrites {
  return useJoinWrites(TASK_LABELS);
}
