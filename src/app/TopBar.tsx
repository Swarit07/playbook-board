import type { Ref } from "react";
import { MenuIcon } from "../components/icons";

interface TopBarProps {
  title: string | undefined;
  isPhone: boolean;
  navOpen: boolean;
  onOpenNav: () => void;
  menuButtonRef: Ref<HTMLButtonElement>;
}

export function TopBar({ title, isPhone, navOpen, onOpenNav, menuButtonRef }: TopBarProps) {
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
    </header>
  );
}
