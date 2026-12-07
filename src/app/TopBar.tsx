import type { Ref } from "react";
import { MenuIcon, SearchIcon } from "../components/icons";

interface TopBarProps {
  title: string | undefined;
  isPhone: boolean;
  navOpen: boolean;
  onOpenNav: () => void;
  menuButtonRef: Ref<HTMLButtonElement>;
  /** Opens the command menu; without it there is no search control. */
  onOpenCommands?: () => void;
}

export function TopBar({
  title,
  isPhone,
  navOpen,
  onOpenNav,
  menuButtonRef,
  onOpenCommands,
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
        <p className="m-0 text-control whitespace-nowrap text-fg-1">{title}</p>
      )}
      {onOpenCommands && (
        <button
          type="button"
          onClick={onOpenCommands}
          aria-haspopup="dialog"
          aria-keyshortcuts="Meta+K Control+K"
          className="control ml-auto inline-flex h-(--control-height) min-w-0 cursor-pointer items-center gap-2.5 rounded-control border-0 bg-transparent px-2.5 text-control text-fg-2"
        >
          <SearchIcon className="size-3.5 flex-none" />
          <span className="truncate">Search tasks or run a command</span>
          <kbd className="rounded-(--label-radius) bg-(--control-fill) px-1.5 py-0.5 font-mono text-(length:--text-label) text-fg-2 max-md:hidden">
            ⌘K
          </kbd>
        </button>
      )}
    </header>
  );
}
