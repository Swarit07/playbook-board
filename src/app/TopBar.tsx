import type { Ref } from "react";
import { MenuIcon, SearchIcon } from "../components/icons";
import { BOARD_NAME } from "./boardName";

interface TopBarProps {
  title: string | undefined;
  isPhone: boolean;
  navOpen: boolean;
  onOpenNav: () => void;
  menuButtonRef: Ref<HTMLButtonElement>;
  /** Opens the command menu; without it there is no search control. */
  onOpenCommands?: () => void;
  /** Receives the element a page's own actions are shown in. */
  actionsRef: Ref<HTMLDivElement>;
}

export function TopBar({
  title,
  isPhone,
  navOpen,
  onOpenNav,
  menuButtonRef,
  onOpenCommands,
  actionsRef,
}: TopBarProps) {
  return (
    <header className="surface-header sticky top-0 z-20 flex h-(--topbar-height) flex-none items-center gap-2.5 pr-4 pl-6 max-md:pl-3">
      {isPhone && (
        <button
          ref={menuButtonRef}
          type="button"
          onClick={onOpenNav}
          aria-label="Open navigation"
          aria-expanded={navOpen}
          aria-controls="sidebar"
          className="control grid size-(--target-touch) cursor-pointer place-items-center rounded-control text-fg-1"
        >
          <MenuIcon width="18" height="18" />
        </button>
      )}
      {title !== undefined && (
        <p className="m-0 text-control whitespace-nowrap text-fg-2">
          {/* The board, then the page; a phone shows the page alone. */}
          <span className="max-md:hidden">
            {BOARD_NAME}{" "}
            <span aria-hidden="true" className="text-fg-faint">
              /
            </span>{" "}
          </span>
          <span className="text-fg-1">{title}</span>
        </p>
      )}
      {onOpenCommands && (
        <button
          type="button"
          onClick={onOpenCommands}
          aria-haspopup="dialog"
          aria-keyshortcuts="Meta+K Control+K"
          className="control mx-auto flex h-(--control-height) min-w-0 flex-[0_1_var(--search-width)] cursor-pointer items-center gap-2 rounded-control border-0 bg-(--search-fill) pr-2 pl-2.5 text-control text-fg-2 shadow-(--field-ring) max-md:mr-0 max-md:size-(--target-touch) max-md:flex-none max-md:justify-center max-md:bg-transparent max-md:pr-0 max-md:pl-0 max-md:shadow-none"
        >
          <SearchIcon className="size-3.5 flex-none" />
          {/* The name stays when a phone shows the icon alone. */}
          <span className="flex-1 truncate text-left max-md:sr-only">
            Search tasks or run a command
          </span>
          <kbd className="rounded-(--label-radius) bg-(--keycap-fill) px-1.5 py-0.5 font-mono text-(length:--text-label) text-fg-2 max-md:hidden">
            ⌘K
          </kbd>
        </button>
      )}
      <div
        ref={actionsRef}
        className={`flex flex-none items-center gap-2.5 ${onOpenCommands ? "" : "ml-auto"}`}
      />
    </header>
  );
}
