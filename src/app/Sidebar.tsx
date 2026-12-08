import { useEffect, useRef, type ComponentType, type SVGProps } from "react";
import { NavLink } from "react-router";
import { BoardIcon, InsightsIcon, LogoIcon, SearchIcon, SidebarIcon } from "../components/icons";
import { GuestSessionControl } from "../features/auth/GuestSessionControl";
import { useTasks } from "../features/board/data/useTasks";
import { TeamSection } from "../features/team/components/TeamSection";
import { useMemberWrites, useMembers } from "../features/team/data/useMembers";
import { BOARD_NAME } from "./boardName";

interface NavItem {
  to: string;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
}

/** A row of the sidebar's navigation: a page link, or Search. */
const ROW =
  "control flex h-(--control-height) w-full cursor-pointer items-center gap-2.5 rounded-control border-0 bg-transparent px-2.25 text-control text-fg-2 pointer-coarse:h-(--target-touch) aria-[current=page]:bg-(--nav-current) aria-[current=page]:text-fg-1";

const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Board", Icon: BoardIcon },
  { to: "/insights", label: "Insights", Icon: InsightsIcon },
];

interface SidebarProps {
  /** Under 768 px the sidebar is a slide-in drawer instead of a rail. */
  isPhone: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** Phone only: whether the drawer is open. */
  open: boolean;
  /** Closes the drawer. `returnFocus` sends focus back to the button that opened it. */
  onClose: (returnFocus: boolean) => void;
  /** Whether to show the team, which needs a guest session. Shown only while expanded. */
  team?: boolean;
  /** Opens the command menu from a Search row; a phone has search in its top bar instead. */
  onOpenCommands?: (() => void) | undefined;
}

export function Sidebar({
  isPhone,
  collapsed,
  onToggleCollapsed,
  open,
  onClose,
  team = false,
  onOpenCommands,
}: SidebarProps) {
  const firstLinkRef = useRef<HTMLAnchorElement>(null);
  const showLabels = isPhone || !collapsed;
  const hidden = isPhone && !open;

  useEffect(() => {
    if (isPhone && open) firstLinkRef.current?.focus();
  }, [isPhone, open]);

  return (
    <aside
      id="sidebar"
      aria-label="Sidebar"
      inert={hidden}
      data-phone-open={isPhone && open ? "" : undefined}
      onKeyDown={(event) => {
        if (isPhone && event.key === "Escape") onClose(true);
      }}
      className={[
        "z-30 flex flex-none flex-col gap-4 overflow-hidden border-r border-sidebar-border bg-sidebar px-2 py-2.5",
        "max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:w-(--sidebar-width-phone) max-md:transition-transform max-md:duration-(--duration-sidebar) max-md:ease-out",
        // Collapsing changes the board's width, so it happens at once rather than reflowing the
        // board on every frame. The phone drawer slides, which moves nothing else.
        "md:sticky md:top-0 md:h-dvh",
        collapsed ? "md:w-(--sidebar-width-collapsed)" : "md:w-(--sidebar-width)",
        hidden ? "max-md:-translate-x-[105%]" : "",
      ].join(" ")}
    >
      <div className="flex h-(--control-height) items-center gap-2 px-1.5">
        <LogoIcon width="18" height="18" className="flex-none text-fg-1" />
        {showLabels && (
          <span className="text-body font-(--weight-semibold) whitespace-nowrap">Playbook</span>
        )}
        {!isPhone && (
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            aria-controls="sidebar"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="control ml-auto grid size-(--control-height-sm) flex-none cursor-pointer place-items-center rounded-control text-fg-2"
          >
            <SidebarIcon />
          </button>
        )}
      </div>

      <nav aria-label="Main" className="flex flex-col gap-0.5 text-control">
        {NAV_ITEMS.map(({ to, label, Icon }, index) => (
          <NavLink
            key={to}
            to={to}
            end
            ref={index === 0 ? firstLinkRef : undefined}
            title={showLabels ? undefined : label}
            onClick={
              isPhone
                ? () => {
                    onClose(false);
                  }
                : undefined
            }
            className={`group ${ROW}`}
          >
            <Icon className="flex-none group-aria-[current=page]:text-accent" />
            <span className={showLabels ? "whitespace-nowrap" : "sr-only"}>{label}</span>
          </NavLink>
        ))}
        {onOpenCommands && !isPhone && (
          <button
            type="button"
            onClick={onOpenCommands}
            aria-haspopup="dialog"
            aria-keyshortcuts="Meta+K Control+K"
            title={showLabels ? undefined : "Search"}
            className={ROW}
          >
            <SearchIcon className="size-4 flex-none" />
            <span className={showLabels ? "whitespace-nowrap" : "sr-only"}>Search</span>
            {showLabels && (
              <kbd className="ml-auto font-mono text-(length:--text-label) text-fg-3">⌘K</kbd>
            )}
          </button>
        )}
      </nav>
      {team && showLabels && <SidebarBoards />}
      {team && showLabels && <SidebarTeam />}
      <div className="mt-auto">
        <GuestSessionControl showLabel={showLabels} />
      </div>
    </aside>
  );
}

/** The guest's one board, with how many of its tasks are open. */
function SidebarBoards() {
  const { tasks, isPending } = useTasks();
  const open = tasks.filter((task) => task.status !== "done").length;
  return (
    // Not a landmark: the page's own Board region keeps its name to itself.
    <div className="flex flex-col gap-0.5 text-control">
      <h2 className="m-0 px-2.25 pb-1 text-meta font-(--weight-regular) text-fg-3">Boards</h2>
      <NavLink
        to="/"
        end
        className="control flex h-(--control-height-board-row) items-center gap-2.5 rounded-control px-2.25 text-fg-2 pointer-coarse:h-(--target-touch)"
      >
        <span
          aria-hidden="true"
          className="size-(--status-size) flex-none rounded-(--status-radius) bg-accent"
        />
        <span className="whitespace-nowrap text-fg-1">{BOARD_NAME}</span>
        {!isPending && (
          <span className="ml-auto font-mono text-meta text-fg-3">
            {open}
            <span className="sr-only"> open {open === 1 ? "task" : "tasks"}</span>
          </span>
        )}
      </NavLink>
    </div>
  );
}

/** The team, read and changed here. A failure says so in a toast, with Retry where it helps. */
function SidebarTeam() {
  const { members, isPending, error, reload } = useMembers();
  const { add, rename, remove } = useMemberWrites();
  const frame = "min-h-0 overflow-y-auto border-t border-sidebar-border px-1.5 pt-3";
  if (isPending) {
    return (
      <p role="status" className={`${frame} m-0 text-meta text-fg-2`}>
        Loading the team…
      </p>
    );
  }
  if (error && members.length === 0) {
    return (
      // The board says it as an alert; here it is plain text, so it is announced once.
      <div className={`${frame} flex flex-col items-start gap-2 text-meta text-fg-2`}>
        Could not load the team.
        <button
          type="button"
          onClick={() => {
            void reload();
          }}
          className="control h-(--control-height-sm) cursor-pointer rounded-control border-0 bg-accent px-3 font-(--weight-semibold) text-accent-ink"
        >
          Retry
        </button>
      </div>
    );
  }
  return (
    <div className={frame}>
      <TeamSection
        members={members}
        onAdd={(member) => {
          add(member);
        }}
        onRename={(id, name) => {
          rename(id, name);
        }}
        onRemove={remove}
      />
    </div>
  );
}
