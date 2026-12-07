import type { BoardSummaryNumbers } from "../../../lib/summary";

/** The title row's numbers, as one quiet mono line with a label on each. */
export function BoardSummary({ summary }: { summary: BoardSummaryNumbers }) {
  const parts = [
    `${String(summary.total)} ${summary.total === 1 ? "task" : "tasks"}`,
    `${String(summary.done)} done`,
    `${String(summary.overdue)} overdue`,
    `${String(summary.percentComplete)}% complete`,
  ];
  return (
    <ul
      aria-label="Board summary"
      className="m-0 flex list-none flex-wrap gap-x-1.5 p-0 font-mono text-(length:--text-meta-lg) text-fg-2"
    >
      {parts.map((part, index) => (
        <li key={part} className="flex gap-1.5 whitespace-nowrap">
          {index > 0 && (
            <span aria-hidden="true" className="text-fg-faint">
              ·
            </span>
          )}
          <span>{part}</span>
        </li>
      ))}
    </ul>
  );
}
