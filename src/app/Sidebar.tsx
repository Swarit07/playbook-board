import { useEffect, useRef, type ComponentType, type SVGProps } from "react";
import { NavLink } from "react-router";
import { BoardIcon, InsightsIcon, LogoIcon, SidebarIcon } from "../components/icons";
import { GuestSessionControl } from "../features/auth/GuestSessionControl";
import { TeamSection } from "../features/team/components/TeamSection";
import { useMemberWrites, useMembers } from "../features/team/data/useMembers";

interface NavItem {
  to: string;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
}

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
}

export function Sidebar({
  isPhone,
  collapsed,
  onToggleCollapsed,
  open,
  onClose,
  team = false,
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
        "md:sticky md:top-0 md:h-dvh md:transition-[width] md:duration-(--duration-sidebar) md:ease-out",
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
            className="control group flex h-(--control-height) items-center pointer-coarse:h-(--target-touch) gap-2.5 rounded-control px-2.25 text-fg-2 aria-[current=page]:bg-(--nav-current) aria-[current=page]:text-fg-1"
          >
            <Icon className="flex-none group-aria-[current=page]:text-accent" />
            <span className={showLabels ? "whitespace-nowrap" : "sr-only"}>{label}</span>
          </NavLink>
        ))}
      </nav>
      {team && showLabels && <SidebarTeam />}
      <div className="mt-auto">
        <GuestSessionControl showLabel={showLabels} />
      </div>
    </aside>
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
