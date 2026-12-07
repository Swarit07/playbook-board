import { useMutationState } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { taskIdOfWrite, taskMutationKey } from "./mutationSupport";
import { SAVED_SHOWN_MS } from "./useUpdateTask";

export type SaveStatus = "idle" | "saving" | "saved";

/**
 * The drawer's quiet save indicator for one task: "saving" while any write for it is unfinished
 * (sending, queued or paused), "saved" for a moment once the last of them succeeds, else "idle".
 */
export function useTaskSaveStatus(id: string | null): SaveStatus {
  const writes = useMutationState({
    filters: { mutationKey: taskMutationKey },
    select: (mutation) => ({
      id: taskIdOfWrite(mutation.state.variables),
      status: mutation.state.status,
    }),
  });
  const mine = id === null ? [] : writes.filter((write) => write.id === id);
  const saving = mine.some((write) => write.status === "pending");
  const lastSucceeded = mine.at(-1)?.status === "success";

  const [saved, setSaved] = useState(false);
  const wasSaving = useRef(saving);
  useEffect(() => {
    const finished = wasSaving.current && !saving;
    wasSaving.current = saving;
    if (saving || !finished || !lastSucceeded) {
      setSaved(false);
      return;
    }
    setSaved(true);
    const timer = setTimeout(() => {
      setSaved(false);
    }, SAVED_SHOWN_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [saving, lastSucceeded]);

  if (saving) return "saving";
  return saved ? "saved" : "idle";
}
