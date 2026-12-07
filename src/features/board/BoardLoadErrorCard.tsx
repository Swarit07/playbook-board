interface BoardLoadErrorCardProps {
  message: string;
  onReload: () => void;
}

/** Shown in the board pane when the board could not be loaded. */
export function BoardLoadErrorCard({ message, onReload }: BoardLoadErrorCardProps) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-well bg-well p-(--pane-padding) text-body text-fg-2 shadow-(--well-ring)"
    >
      <p className="m-0">{message}</p>
      <button
        type="button"
        onClick={onReload}
        className="h-(--control-height) cursor-pointer rounded-control border-0 bg-accent px-3 text-control font-(--weight-semibold) text-accent-ink"
      >
        Reload
      </button>
    </div>
  );
}
