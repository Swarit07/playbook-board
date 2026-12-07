/** A quiet line while the browser is offline: the board stays usable and writes wait. */
export function OfflineNotice() {
  return (
    <p role="status" className="m-0 text-meta text-fg-2">
      You are offline. Changes will be sent when the connection returns.
    </p>
  );
}
