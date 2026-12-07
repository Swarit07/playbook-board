import { launchFailureCopy, type LaunchFailure } from "./launchFailure";
import { CARD_ACTION, FullPageCard } from "./FullPageCard";

interface LaunchFailedCardProps {
  failure: LaunchFailure;
  onRetry: () => void;
}

export function LaunchFailedCard({ failure, onRetry }: LaunchFailedCardProps) {
  return (
    <FullPageCard
      title="Playbook could not start"
      action={
        <button type="button" onClick={onRetry} className={CARD_ACTION}>
          Retry
        </button>
      }
    >
      <p className="m-0">{launchFailureCopy[failure]}</p>
    </FullPageCard>
  );
}
