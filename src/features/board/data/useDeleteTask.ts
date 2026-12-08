import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { dismissToast, showToast, useToasts } from "../../../components/toast/toastStore";
import { queryKeys } from "../../../lib/queryKeys";
import { failedDrafts } from "../../task/data/failedDrafts";
import { deleteTask } from "./api";
import { invalidateAfter, rollBack, taskMutationKey, writeOptimistically } from "./mutationSupport";
import { pendingDeletes, takeUnsavedWhileHidden } from "./pendingDeletes";
import type { Task } from "./types";

/**
 * Returns a function that deletes a task with Undo. The card is hidden at once and a toast with
 * Undo shows. The delete is sent when that toast goes without Undo: it expires, is dismissed, or
 * is pushed out by newer toasts. If the board goes away first, every waiting delete is sent then.
 * A failed delete brings the card back with Retry.
 */
export function useDeleteTask(): (id: string, onUndo: () => void) => void {
  const client = useQueryClient();
  const pending = useMemo(() => pendingDeletes(client), [client]);

  const { mutate } = useMutation({
    mutationKey: taskMutationKey,
    mutationFn: ({ id }: { id: string }) => deleteTask(id),
    // The row stays in the cache, hidden; this cancels fetches and holds refetches until it settles.
    onMutate: () => writeOptimistically(client, (tasks) => tasks),
    onSuccess: (_data, { id }) => {
      client.setQueryData<Task[]>(queryKeys.tasks(), (tasks) => tasks?.filter((t) => t.id !== id));
      pendingDeletes(client).remove(id);
      // The task is gone, so its unsent comments have nowhere to go: they could not be seen,
      // retried or let go, yet the leave prompt would count them. A failed delete brings the card
      // back, and they stay with it.
      failedDrafts(client).remove((draft) => draft.taskId === id);
    },
    onError: (error, variables) => {
      pendingDeletes(client).remove(variables.id);
      rollBack(client, undefined, error, "delete", () => {
        pendingDeletes(client).set(variables.id, { phase: "sending" });
        mutate(variables);
      });
    },
    onSettled: (_data, _error, { id }) => {
      invalidateAfter(client, id);
    },
  });

  const send = useRef((id: string) => {
    pending.set(id, { phase: "sending" });
    mutate({ id });
  });
  useEffect(() => {
    send.current = (id: string) => {
      pending.set(id, { phase: "sending" });
      mutate({ id });
    };
  });

  const toasts = useToasts();
  useEffect(() => {
    const shown = new Set(toasts.map((toast) => toast.id));
    for (const [id, entry] of pending.entries()) {
      if (entry.phase === "waiting" && !shown.has(entry.toastId)) send.current(id);
    }
  }, [toasts, pending]);

  useEffect(
    () => () => {
      for (const [id, entry] of pending.entries()) {
        if (entry.phase !== "waiting") continue;
        send.current(id);
        dismissToast(entry.toastId);
      }
    },
    [pending],
  );

  return useCallback(
    (id: string, onUndo: () => void) => {
      const toastId = showToast({
        tone: "success",
        message: "Task deleted.",
        action: {
          label: "Undo",
          // onUndo first, so the page knows what came back before it renders it.
          onAction: () => {
            onUndo();
            pending.remove(id);
            if (takeUnsavedWhileHidden(client, id)) {
              showToast({
                tone: "error",
                message: "An earlier change to this task was not saved.",
              });
            }
          },
        },
      });
      pending.set(id, { phase: "waiting", toastId });
    },
    [client, pending],
  );
}
