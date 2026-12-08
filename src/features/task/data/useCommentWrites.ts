import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { queryKeys } from "../../../lib/queryKeys";
import { isPendingDelete } from "../../board/data/pendingDeletes";
import { reportSaveFailure } from "../../board/data/saveFailures";
import {
  LinkGoneError,
  describeWriteError,
  holdLists,
  isFinal,
  releaseLists,
  reportFailure,
} from "../../team/data/writeSupport";
import type { Comment } from "../types";
import { insertComment } from "./api";
import { failedDrafts } from "./failedDrafts";
import { newCommentSchema, refusalOf, type NewComment, type TextWriteResult } from "./schemas";
import { COMMENT_COPY, commentWriteKey } from "./support";

/*
 * A send is one insert of one new row with the id the browser chose: it can never change or
 * remove another comment. No trigger records comments, so a send does not refetch the activity.
 */

interface SendRequest {
  /** The task, read by the save indicator. */
  id: string;
  row: NewComment;
}

export interface CommentWrites {
  /**
   * Sends a comment and shows it at once, or says why not: refused when the body is empty or too
   * long, the task is waiting to be deleted, or its comments have not loaded.
   */
  send: (taskId: string, body: string) => TextWriteResult;
}

export interface FailedCommentDraft {
  body: string;
  /** Sends it again, once; the toast's Retry then does nothing. */
  retry: () => void;
  /** Forgets it and closes its toast. */
  discard: () => void;
}

const listOf = (client: QueryClient, taskId: string) =>
  client.getQueryData<Comment[]>(queryKeys.taskComments(taskId));

/** Whether a comment can be sent for the task now. */
const sendable = (client: QueryClient, taskId: string) =>
  listOf(client, taskId) !== undefined && !isPendingDelete(client, taskId);

export function useCommentWrites(): CommentWrites {
  const client = useQueryClient();
  const drafts = failedDrafts(client);

  const { mutate } = useMutation({
    mutationKey: commentWriteKey,
    mutationFn: ({ row }: SendRequest) => insertComment(row),
    onMutate: async ({ id: taskId, row }) => {
      const key = queryKeys.taskComments(taskId);
      await holdLists(client, [key]);
      client.setQueryData<Comment[]>(key, (rows) =>
        rows && !rows.some((r) => r.id === row.id)
          ? [...rows, { ...row, user_id: "", created_at: new Date().toISOString() }]
          : rows,
      );
    },
    onSuccess: (_data, { id: taskId, row }) => {
      // The same text, now saved, needs no draft: its Retry would post it twice.
      drafts.remove((draft) => draft.taskId === taskId && draft.body === row.body);
    },
    onError: (error, { id: taskId, row }) => {
      client.setQueryData<Comment[]>(queryKeys.taskComments(taskId), (rows) =>
        rows?.filter((r) => r.id !== row.id),
      );
      // The task is gone, so there is no task to put the text back on: no draft is kept, and the
      // leave-page count does not include it.
      if (error instanceof LinkGoneError) {
        void client.invalidateQueries({ queryKey: queryKeys.tasks() });
        reportFailure(client, COMMENT_COPY, error, null);
        return;
      }
      const retry = () => {
        if (!drafts.find(row.id) || !sendable(client, taskId)) return;
        drafts.remove((draft) => draft.commentId === row.id);
        // A send that timed out may have been saved: once the refetch lists it, nothing is left to
        // send. Otherwise the same id goes again, and a duplicate reads back as saved.
        if (!listOf(client, taskId)?.some((r) => r.id === row.id)) mutate({ id: taskId, row });
      };
      // The toast and the composer offer the same Retry. It sends once: the draft it removes
      // first is what it checks for. No drawer alert: the composer already shows the draft. The
      // toast offers none where Retry cannot help, as every other write's does. The composer shows
      // the task's oldest failed comment, so when this one is it, the open drawer says it and the
      // toast does not say it again.
      const toastId = isPendingDelete(client, taskId)
        ? null
        : reportSaveFailure(client, {
            message: describeWriteError(COMMENT_COPY, error),
            retry: isFinal(error) ? null : retry,
            ...(drafts.first(taskId) ? {} : { saidIn: taskId }),
          }).toastId;
      drafts.add({ commentId: row.id, taskId, body: row.body, toastId, retry });
    },
    onSettled: (_data, _error, { id: taskId }) => {
      releaseLists(client, [queryKeys.taskComments(taskId)]);
    },
  });

  const send = useCallback(
    (taskId: string, body: string) => {
      if (!sendable(client, taskId)) return "refused";
      const row = newCommentSchema.safeParse({ id: crypto.randomUUID(), task_id: taskId, body });
      if (!row.success) return refusalOf(body);
      mutate({ id: taskId, row: row.data });
      return "sent";
    },
    [client, mutate],
  );

  return { send };
}

/**
 * The task's oldest comment whose send failed, or null: its text, a Retry, and a way to let it
 * go. It outlives the drawer, so closing the drawer does not lose the text.
 */
export function useFailedCommentDraft(taskId: string): FailedCommentDraft | null {
  const client = useQueryClient();
  const drafts = failedDrafts(client);
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.first(taskId));
  return useMemo(
    () =>
      draft && {
        body: draft.body,
        retry: draft.retry,
        discard: () => {
          drafts.remove((entry) => entry.commentId === draft.commentId);
        },
      },
    [draft, drafts],
  );
}

/**
 * How many comments failed to send and are kept only as drafts, on every task, so the leave-page
 * prompt can warn before a reload loses them. A send that failed because its task is gone keeps
 * no draft (there is no task to put it back on), so it is not counted.
 */
export function useFailedCommentDraftCount(): number {
  const drafts = failedDrafts(useQueryClient());
  return useSyncExternalStore(drafts.subscribe, drafts.count);
}
