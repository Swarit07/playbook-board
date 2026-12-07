import { priorityOf } from "./statuses";

const BAR_HEIGHTS = ["h-1", "h-1.75", "h-2.75"] as const;

/** Three bars plus the priority's name. Urgent lights all three in the danger color. */
export function PriorityMeter({ priority }: { priority: string }) {
  const { name, bars, urgent } = priorityOf(priority);
  const lit = urgent ? "bg-(--priority-urgent)" : "bg-(--priority-bar)";
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className="flex h-2.75 items-end gap-0.5">
        {BAR_HEIGHTS.map((height, index) => (
          <span
            key={height}
            className={`w-0.75 rounded-(--priority-bar-radius) ${height} ${index < bars ? lit : "bg-(--priority-bar-off)"}`}
          />
        ))}
      </span>
      <span>{name}</span>
    </span>
  );
}
