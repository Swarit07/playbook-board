import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { queryKeys } from "../../../lib/queryKeys";
import { updateTaskPositions } from "./api";
import { applyPositionUpdates, planMove, type PositionUpdate } from "./cache";
import { invalidateAfter, rollBack, taskMutationKey, writeOptimistically } from "./mutationSupport";
import { moveTaskInputSchema, type MoveTaskInput } from "./schemas";
import type { Task } from "./types";

/**
 * Returns a function that moves a card at once and saves it. The planned updates are the
 * mutation's input, so Retry sends exactly the same set again.
 */
export function useMoveTask(): (input: MoveTaskInput) => void {
  const client = useQueryClient();

  const { mutate } = useMutation({
    mutationKey: taskMutationKey,
    mutationFn: (updates: PositionUpdate[]) => updateTaskPositions(updates),
    onMutate: (updates) =>
      writeOptimistically(client, (tasks) => applyPositionUpdates(tasks, updates)),
    onError: (error, updates, snapshot) => {
      rollBack(client, snapshot, error, "move", () => {
        mutate(updates);
      });
      // Some of a re-space's rows may have been written: show what the server now holds.
      if (updates.length > 1) void client.invalidateQueries({ queryKey: queryKeys.tasks() });
    },
    onSettled: (_data, error, updates) => {
      invalidateAfter(client, updates[0]?.id ?? "", error !== null && updates.length > 1);
    },
  });

  return useCallback(
    (input: MoveTaskInput) => {
      const parsed = moveTaskInputSchema.parse(input);
      mutate(planMove(client.getQueryData<Task[]>(queryKeys.tasks()) ?? [], parsed));
    },
    [client, mutate],
  );
}
