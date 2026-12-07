import { useIsMutating } from "@tanstack/react-query";
import { useEffect } from "react";
import { useFailedCommentDraftCount } from "../task/data/useCommentWrites";
import { taskMutationKey } from "./data/mutationSupport";
import { usePendingDeletes } from "./data/pendingDeletes";

/**
 * Asks before the page is closed or reloaded while any task write is unfinished: sending, waiting
 * its turn behind another write, or paused offline. All of those count as pending, and so does a
 * delete still waiting on its Undo toast, and a comment that failed to send and is kept only as a
 * draft. The browser
 * shows its own wording; custom text is ignored, so none is set. Called once in the root layout,
 * so it covers every route: a write paused on the board is still unsaved on Insights.
 */
export function useUnsavedWritesWarning(): void {
  const writes = useIsMutating({ mutationKey: taskMutationKey });
  // A delete waiting on its Undo toast has not been sent yet.
  const deletes = usePendingDeletes().size;
  // A comment that failed to send lives only in this tab until it is sent or let go.
  const drafts = useFailedCommentDraftCount();
  const unsaved = writes + deletes + drafts > 0;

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
