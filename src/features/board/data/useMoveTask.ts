import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { dismissToast } from "../../../components/toast/toastStore";
import { queryKeys } from "../../../lib/queryKeys";
import { updateTaskPositions } from "./api";
import { applyPositionUpdates, planMove, type PositionUpdate } from "./cache";
import { TaskMissingError } from "./errors";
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
}

/** How many times each card has been moved, so a failure's Retry knows when it is out of date. */
const moveCounts = new Map<string, number>();
/** The open failure toast for each card, closed when that card is moved again. */
const failureToasts = new Map<string, number>();

function request(input: MoveTaskInput): MoveRequest {
  return { input, plan: planMove([], input) };
}

/** Returns a function that moves a card at once and saves it. */
export function useMoveTask(): (input: MoveTaskInput) => void {
  const client = useQueryClient();

  const { mutate } = useMutation({
    mutationKey: taskMutationKey,
    mutationFn: ({ plan }: MoveRequest) => updateTaskPositions(plan),
    onMutate: (move) => {
      const { id } = move.input;
      moveCounts.set(id, (moveCounts.get(id) ?? 0) + 1);
      const openToast = failureToasts.get(id);
      if (openToast !== undefined) {
        dismissToast(openToast);
        failureToasts.delete(id);
      }
      return writeOptimistically(client, (tasks) => {
        move.plan = planMove(tasks, move.input);
        return applyPositionUpdates(tasks, move.plan);
      });
    },
    onError: (error, { input, plan }, snapshot) => {
      const { id } = input;
      const missing = error instanceof TaskMissingError;
      const attempt = moveCounts.get(id);
      const retry = () => {
        if (moveCounts.get(id) === attempt) mutate(request(input));
      };
      failureToasts.set(id, rollBack(client, snapshot, error, "move", missing ? null : retry));
      // Some of a re-space's rows may have been written, or the card is gone: show what the
      // server now holds.
      if (missing || plan.length > 1)
        void client.invalidateQueries({ queryKey: queryKeys.tasks() });
    },
    onSettled: (_data, error, { input, plan }) => {
      const refetched = error !== null && (error instanceof TaskMissingError || plan.length > 1);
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
