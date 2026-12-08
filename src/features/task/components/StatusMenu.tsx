import { Menu } from "@base-ui/react/menu";
import { CheckIcon, ChevronDownIcon } from "../../../components/icons";
import { StatusSquare } from "../../board/components/StatusSquare";
import { STATUSES } from "../../board/components/statuses";
import type { TaskStatus } from "../../board/data/types";
import "../../../components/rim.css";

interface StatusMenuProps {
  status: string;
  onChange: (status: TaskStatus) => void;
}

const isStatus = (value: unknown): value is TaskStatus =>
  STATUSES.some((info) => info.id === value);

/** The task's status as a menu of the four columns; the current one is checked, not only colored. */
export function StatusMenu({ status, onChange }: StatusMenuProps) {
  const current = STATUSES.find((info) => info.id === status) ?? STATUSES[0];
  if (!current) return null;

  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`Status: ${current.name}`}
        className="control flex h-(--control-height-status) cursor-pointer items-center gap-2 rounded-control border-0 bg-(--control-fill) pr-2.5 pl-2 text-control text-fg-1"
      >
        <StatusSquare color={current.color} />
        {current.name}
        <ChevronDownIcon className="text-fg-2" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="start" className="z-50">
          <Menu.Popup
            aria-label="Status"
            className="surface-float rim-sweep flex w-50 flex-col rounded-card p-1 outline-none origin-(--transform-origin) transition-[opacity,scale] duration-(--duration-popover) ease-out data-ending-style:scale-(--scale-popover) data-ending-style:opacity-0 data-starting-style:scale-(--scale-popover) data-starting-style:opacity-0"
          >
            <Menu.RadioGroup
              value={current.id}
              onValueChange={(value: unknown) => {
                if (isStatus(value) && value !== current.id) onChange(value);
              }}
            >
              {STATUSES.map((info) => (
                <Menu.RadioItem
                  key={info.id}
                  value={info.id}
                  closeOnClick
                  className="flex h-(--control-height) cursor-pointer pointer-coarse:h-(--target-touch) items-center gap-2 rounded-control px-2.5 text-control text-fg-1 outline-none data-highlighted:bg-(--control-hover)"
                >
                  <StatusSquare color={info.color} />
                  {info.name}
                  <Menu.RadioItemIndicator className="ml-auto flex text-accent">
                    <CheckIcon />
                  </Menu.RadioItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
