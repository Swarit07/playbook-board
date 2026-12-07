import { BUTTON_SECONDARY } from "../../../components/fields";
import type { SectionLoad } from "./sectionLoad";

/**
 * Says a section's list is loading, or failed to load with Retry, in the place the list takes, so
 * the drawer does not jump when it arrives. Renders nothing once the list is there.
 */
export function SectionState({ load, what }: { load: SectionLoad; what: string }) {
  if (load.isPending) {
    return <p className="m-0 min-h-(--control-height) text-meta text-fg-3">Loading {what}…</p>;
  }
  if (!load.error) return null;
  return (
    <div role="alert" className="flex flex-col items-start gap-2 text-meta text-fg-2">
      <p className="m-0">{load.error}</p>
      <button type="button" className={BUTTON_SECONDARY} onClick={load.onRetry}>
        Retry
      </button>
    </div>
  );
}
