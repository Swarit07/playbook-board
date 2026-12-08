import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { COLOR_NAMES, LABEL_COLORS, toLabelColor, type LabelColor } from "../lib/colors";
import { CheckIcon } from "./icons";
import { SWATCH_CLASS } from "./swatches";

interface ColorChoiceProps {
  value: LabelColor;
  onChange: (color: LabelColor) => void;
  labelledBy: string;
}

/**
 * The six colors as one radio group. Each is named in words, and the chosen one carries a
 * check, so the choice never rests on color alone. Arrow keys move and choose.
 */
export function ColorChoice({ value, onChange, labelledBy }: ColorChoiceProps) {
  return (
    <RadioGroup
      aria-labelledby={labelledBy}
      value={value}
      onValueChange={(next: unknown) => {
        if (typeof next === "string") onChange(toLabelColor(next));
      }}
      className="flex flex-wrap gap-1.5 pointer-coarse:gap-5"
    >
      {LABEL_COLORS.map((color) => (
        <Radio.Root
          key={color}
          value={color}
          aria-label={COLOR_NAMES[color]}
          title={COLOR_NAMES[color]}
          className={`pressable touch-target grid size-(--target-min) cursor-pointer place-items-center rounded-full border-0 p-0 focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-offset-(length:--focus-ring-offset) focus-visible:outline-(--focus-ring-color) focus-visible:outline-solid ${SWATCH_CLASS[color]}`}
        >
          <Radio.Indicator className="flex">
            <CheckIcon />
          </Radio.Indicator>
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
