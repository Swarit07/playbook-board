import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { dismissToast } from "../../../components/toast/toastStore";
import { queryKeys } from "../../../lib/queryKeys";
import { updateTaskPositions } from "./api";
import { applyPositionUpdates, planMove, type PositionUpdate } from "./cache";
import { TaskMissingError } from "./errors";
import { isPendingDelete, noteUnsavedWhileHidden } from "./pendingDeletes";
import { invalidateAfter, rollBack, taskMutationKey, writeOptimistically } from "./mutationSupport";
import { moveTaskInputSchema, type MoveTaskInput } from "./schemas";

/**
 * One attempt at a move. `plan` is worked out in onMutate from the cache as it is at that moment
 * (including any re-space), so a Retry plans again against the current board rather than
 * replaying rows from an older one.
 */
interface MoveRequest {
  input: MoveTaskInput;
  plan: PositionUpdate[];
  /** The card's move count when this move started. */
  attempt: number;
  /** Set when the failure path has already refetched the task list. */
  refetched: boolean;
}

/** How many times each card has been moved, so a failure's Retry knows when it is out of date. */
const moveCounts = new Map<string, number>();
/** The open failure toast for each card, closed when that card is moved again. */
const failureToasts = new Map<string, number>();

function request(input: MoveTaskInput): MoveRequest {
  return { input, plan: planMove([], input), attempt: 0, refetched: false };
}

function closeFailureToast(taskId: string) {
  const open = failureToasts.get(taskId);
  if (open !== undefined) {
    dismissToast(open);
    failureToasts.delete(taskId);
  }
}

/** Returns a function that moves a card at once and saves it. */
export function useMoveTask(): (input: MoveTaskInput) => void {
  const client = useQueryClient();

  const { mutate } = useMutation({
    mutationKey: taskMutationKey,
    mutationFn: ({ plan }: MoveRequest) => updateTaskPositions(plan),
    onMutate: (move) => {
      const { id } = move.input;
      move.attempt = (moveCounts.get(id) ?? 0) + 1;
      moveCounts.set(id, move.attempt);
      closeFailureToast(id);
      return writeOptimistically(client, (tasks) => {
        move.plan = planMove(tasks, move.input);
        return applyPositionUpdates(tasks, move.plan);
      });
    },
    onError: (error, move, snapshot) => {
      const { input, plan, attempt } = move;
      const { id } = input;
      // The card has been moved again since this move started. That later move decides where the
      // card is; rolling back or offering Retry here would undo it. The refetch after the last
      // move settles shows what the server holds.
      if (moveCounts.get(id) !== attempt) return;
      // The card is waiting to be deleted: no Retry for a card the person can't see. The refetch
      // after the last write settles shows what the server holds, should Undo bring it back.
      if (isPendingDelete(client, id)) {
        noteUnsavedWhileHidden(client, id);
        return;
      }

      const missing = error instanceof TaskMissingError;
      const retry = () => {
        if (moveCounts.get(id) === attempt) mutate(request(input));
      };
      closeFailureToast(id);
      failureToasts.set(id, rollBack(client, snapshot, error, "move", missing ? null : retry));
      // Some of a re-space's rows may have been written, or the card is gone: show what the
      // server now holds.
      if (missing || plan.length > 1) {
        move.refetched = true;
        void client.invalidateQueries({ queryKey: queryKeys.tasks() });
      }
    },
    onSettled: (_data, _error, { input, refetched }) => {
      invalidateAfter(client, input.id, refetched);
    },
  });

  return useCallback(
    (input: MoveTaskInput) => {
      mutate(request(moveTaskInputSchema.parse(input)));
    },
    [mutate],
  );
}
