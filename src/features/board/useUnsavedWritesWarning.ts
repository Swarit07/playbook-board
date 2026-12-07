import { useIsMutating } from "@tanstack/react-query";
import { useEffect } from "react";
import { taskMutationKey } from "./data/mutationSupport";

/**
 * Asks before the page is closed or reloaded while any task write is unfinished: sending, waiting
 * its turn behind another write, or paused offline. All of those count as pending. The browser
 * shows its own wording; custom text is ignored, so none is set.
 */
export function useUnsavedWritesWarning(): void {
  const unsaved = useIsMutating({ mutationKey: taskMutationKey }) > 0;

  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => {
      window.removeEventListener("beforeunload", ask);
    };
  }, [unsaved]);
}
