import { useIsMutating } from "@tanstack/react-query";
import { useEffect } from "react";
import { taskMutationKey } from "./data/mutationSupport";
import { usePendingDeletes } from "./data/pendingDeletes";

/**
 * Asks before the page is closed or reloaded while any task write is unfinished: sending, waiting
 * its turn behind another write, or paused offline. All of those count as pending, and so does a
 * delete still waiting on its Undo toast. The browser
 * shows its own wording; custom text is ignored, so none is set. Called once in the root layout,
 * so it covers every route: a write paused on the board is still unsaved on Insights.
 */
export function useUnsavedWritesWarning(): void {
  const writes = useIsMutating({ mutationKey: taskMutationKey });
  // A delete waiting on its Undo toast has not been sent yet.
  const deletes = usePendingDeletes().size;
  const unsaved = writes + deletes > 0;

  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Browsers before Chrome 119 ask only when returnValue is set, deprecated as it is.
      // eslint-disable-next-line @typescript-eslint/no-deprecated
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", ask);
    return () => {
      window.removeEventListener("beforeunload", ask);
    };
  }, [unsaved]);
}
