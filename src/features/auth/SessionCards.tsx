import { CARD_ACTION, FullPageCard } from "./FullPageCard";
import { reloadPage } from "./page";

/** While this tab signs out. The board is already gone, so nothing can write. */
export function EndingCard() {
  return (
    <FullPageCard role="status" title="Ending your guest session">
      <p className="m-0">Sign in opens next.</p>
    </FullPageCard>
  );
}

interface SessionLeftCardProps {
  reason: "ended" | "switched";
  lost: boolean;
}

/** In place of a board this tab's browser has left. Continue loads the page again from scratch. */
export function SessionLeftCard({ reason, lost }: SessionLeftCardProps) {
  return (
    <FullPageCard
      title={reason === "ended" ? "Guest session ended" : "Guest session changed"}
      action={
        <button type="button" onClick={reloadPage} className={CARD_ACTION}>
          Continue
        </button>
      }
    >
      <p className="m-0">
        {reason === "ended"
          ? "This guest session was ended in another tab."
          : "This tab is no longer on the current guest session."}
      </p>
      {lost && <p className="m-0">Changes still saving in this tab may not have been saved.</p>}
    </FullPageCard>
  );
}
