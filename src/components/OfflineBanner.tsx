import { OfflineIcon } from "./icons";

/** Shown while the browser is offline. Changes made meanwhile wait and are sent on reconnect. */
export function OfflineBanner() {
  return (
    <p
      role="status"
      className="surface-float m-0 flex items-center gap-2.5 rounded-card px-3.5 py-2.5 text-control text-fg-1"
    >
      <OfflineIcon className="flex-none text-(--warning)" />
      <span>
        <span className="font-(--weight-semibold)">You are offline.</span> Your changes are kept and
        will be sent when the connection returns.
      </span>
    </p>
  );
}
