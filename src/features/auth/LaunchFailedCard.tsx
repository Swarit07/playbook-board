import { launchFailureCopy, type LaunchFailure } from "./launchFailure";
import { FullPageCard } from "./FullPageCard";

interface LaunchFailedCardProps {
  failure: LaunchFailure;
  onRetry: () => void;
}

export function LaunchFailedCard({ failure, onRetry }: LaunchFailedCardProps) {
  return (
    <FullPageCard
      title="Playbook could not start"
      action={
        <button
          type="button"
          onClick={onRetry}
          className="h-(--control-height) cursor-pointer rounded-(--radius-control) border-0 bg-(--accent) px-4 text-(length:--text-control) font-(--weight-semibold) text-(--accent-ink) transition-transform duration-(--duration-press) ease-(--ease-out) outline-offset-(--focus-ring-offset) focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-(--focus-ring-color) active:scale-(--press-scale)"
        >
          Retry
        </button>
      }
    >
      <p className="m-0">{launchFailureCopy[failure]}</p>
    </FullPageCard>
  );
}
