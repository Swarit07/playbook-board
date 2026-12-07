/** A column, or the board, with tasks but none that pass the filters. */
export function NoMatches({ onClear }: { onClear: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2 px-2.5 py-3.5 text-control text-fg-2">
      <p className="m-0">No tasks match these filters.</p>
      <button
        type="button"
        onClick={onClear}
        className="control h-6.5 cursor-pointer rounded-control border-0 bg-(--control-fill) px-2 font-[inherit] text-(length:--text-meta-lg) text-fg-1"
      >
        Clear filters
      </button>
    </div>
  );
}
