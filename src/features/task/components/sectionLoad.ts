/** Where a drawer section's list is: loading, failed to load, or there. */
export interface SectionLoad {
  isPending: boolean;
  /** Fixed copy for a failed load, or null. */
  error: string | null;
  onRetry: () => void;
}

/** Whether a section's list can be shown and changed. */
export const isLoaded = (load: SectionLoad | undefined) =>
  !load || (!load.isPending && load.error === null);
