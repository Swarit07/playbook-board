import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useMatches } from "react-router";
import { useEdgeLight } from "../components/useEdgeLight";
import { useMediaQuery } from "../components/useMediaQuery";
import { isArrival } from "./arrival";
import { CommandHost } from "./CommandHost";
import { isPageHandle } from "./pages";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { TopBarSlotContext } from "./topBarSlot";

const PHONE = "(max-width: 767px)";

/**
 * The chrome around a page: skip link, sidebar, sticky top bar and the main landmark. With
 * `commands`, once a guest session exists, it also holds the command menu for every page.
 */
export function AppShell({
  children,
  commands = false,
}: {
  children: ReactNode;
  commands?: boolean;
}) {
  const isPhone = useMediaQuery(PHONE);
  useEdgeLight();
  const [collapsed, setCollapsed] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const title = useMatches()
    .map((match) => match.handle)
    .findLast(isPageHandle)?.title;

  const drawerOpen = isPhone && navOpen;

  // Focus can only return to the menu button once the page behind the drawer is no longer inert.
  const restoreFocusToMenu = useRef(false);
  const closeNav = (returnFocus: boolean) => {
    restoreFocusToMenu.current = returnFocus;
    setNavOpen(false);
  };
  useEffect(() => {
    if (drawerOpen || !restoreFocusToMenu.current) return;
    restoreFocusToMenu.current = false;
    menuButtonRef.current?.focus();
  }, [drawerOpen]);

  // After a client-side navigation, move focus to the new page so screen readers announce it.
  const location = useLocation();
  const { pathname } = location;
  const previousPath = useRef(pathname);
  // Arriving from Sign in mounts the chrome fresh, so the effect below has no change to see.
  const arrived = useRef(isArrival(location.state as unknown));
  useEffect(() => {
    if (arrived.current) mainRef.current?.focus();
  }, []);
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    mainRef.current?.focus();
  }, [pathname]);

  return (
    <div className="relative z-10 flex min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-control bg-accent px-3 py-2 text-control font-(--weight-semibold) text-accent-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>

      <Sidebar
        team={commands}
        isPhone={isPhone}
        collapsed={collapsed}
        onToggleCollapsed={() => {
          setCollapsed((value) => !value);
        }}
        open={drawerOpen}
        onClose={closeNav}
        onOpenCommands={
          commands
            ? () => {
                setCommandsOpen(true);
              }
            : undefined
        }
      />

      {drawerOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => {
            closeNav(true);
          }}
          className="fixed inset-0 z-25 cursor-pointer border-0 bg-scrim"
        />
      )}

      <div inert={drawerOpen} className="flex min-w-0 flex-1 flex-col">
        <TopBar
          title={title}
          isPhone={isPhone}
          navOpen={drawerOpen}
          onOpenNav={() => {
            setNavOpen(true);
          }}
          menuButtonRef={menuButtonRef}
          actionsRef={setActions}
          onOpenCommands={
            commands
              ? () => {
                  setCommandsOpen(true);
                }
              : undefined
          }
        />
        <main
          id="main"
          ref={mainRef}
          tabIndex={-1}
          className="mx-auto flex w-full max-w-(--grid-max-width) flex-col gap-4 px-6 pt-5.5 pb-10 max-md:px-3"
        >
          <TopBarSlotContext value={actions}>{children}</TopBarSlotContext>
        </main>
      </div>
      {commands && (
        <CommandHost
          open={commandsOpen}
          onOpenChange={setCommandsOpen}
          sidebar={
            isPhone
              ? null
              : {
                  collapsed,
                  toggle: () => {
                    setCollapsed((value) => !value);
                  },
                }
          }
        />
      )}
    </div>
  );
}
