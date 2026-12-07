import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { PriorityMeter } from "../../board/components/PriorityMeter";

export type Priority = "low" | "normal" | "high" | "urgent";

const PRIORITIES: readonly Priority[] = ["low", "normal", "high", "urgent"];
const isPriority = (value: unknown): value is Priority => PRIORITIES.includes(value as Priority);

interface PriorityControlProps {
  priority: string;
  labelledBy: string;
  onChange: (priority: Priority) => void;
}

/** Low, Medium, High, Urgent as one radio group: arrow keys move and choose (D10: normal is Medium). */
export function PriorityControl({ priority, labelledBy, onChange }: PriorityControlProps) {
  return (
    <RadioGroup
      aria-labelledby={labelledBy}
      value={priority}
      onValueChange={(value: unknown) => {
        if (isPriority(value) && value !== priority) onChange(value);
      }}
      className="flex flex-wrap gap-0.5 justify-self-start rounded-control bg-(--control-fill) p-0.5"
    >
      {PRIORITIES.map((value) => (
        <Radio.Root
          key={value}
          value={value}
          className="control flex h-6.5 cursor-pointer items-center rounded-(--radius-control-sm) px-1.5 max-md:px-1 text-(length:--text-meta-lg) text-fg-2 data-checked:bg-(--control-selected) data-checked:text-fg-1"
        >
          <PriorityMeter priority={value} />
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
