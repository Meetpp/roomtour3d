"use client";

import Link from "next/link";
import {
  Activity,
  Building2,
  CalendarCheck,
  Columns2,
  CreditCard,
  FolderKanban,
  Heart,
  Home,
  Images,
  KeyRound,
  Inbox,
  LayoutDashboard,
  LayoutPanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ScanLine,
  Settings,
  ShieldCheck,
  Sun,
  SunMedium,
  TrendingUp,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/api";
import { activeModule, address, MENU, type ModuleId } from "@/components/shell/role-menu";
import type { Rail } from "@/components/shell/use-rail";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { useNavUser } from "@/features/auth/session";
import { en } from "@/i18n/en";
import { usePlansWaiting } from "@/features/plan-to-home/use-plans";

export type NavItem = {
  href: string;
  label: string;
  /** For the app bar of a phone, where the full label does not fit. */
  shortLabel?: string;
  icon: LucideIcon;
  /** Shows a trailing add button, as Library and Tools do in the reference. */
  addable?: boolean;
  /** A number that waits for the person, such as plans to check. */
  count?: number;
};

/** For a visitor with a link and no account. */
const visitor: NavItem[] = [
  { href: "/", label: "My homes", icon: Home, addable: true },
  { href: "/homes", label: "Sun and rooms", icon: Sun },
];

const ICONS: Record<ModuleId, LucideIcon> = {
  overview: LayoutDashboard,
  today: SunMedium,
  plansToCheck: LayoutPanelLeft,
  projects: Building2,
  projectsToShare: Building2,
  myHomes: FolderKanban,
  savedHomes: Heart,
  leads: UserRound,
  myLeads: UserRound,
  bookings: CalendarCheck,
  myBookings: CalendarCheck,
  team: UsersRound,
  myAgents: UsersRound,
  activity: Activity,
  payment: CreditCard,
  myResults: TrendingUp,
  compare: Columns2,
  images: Images,
  adminOverview: LayoutDashboard,
  requests: Inbox,
  businesses: Building2,
  payments: CreditCard,
  planReading: ScanLine,
  privacyPolicy: ShieldCheck,
  security: KeyRound,
  settings: Settings,
};

const SHORT_LABEL: Partial<Record<ModuleId, string>> = en.access.appBar.short;

/** The links of a role. role-menu.ts holds the list. The API checks the role on every request. */
const roleItems = (role: Role, plansWaiting: number): NavItem[] =>
  MENU[role].map((id) => ({
    href: address(id),
    label: en.access.menu[id],
    shortLabel: SHORT_LABEL[id],
    icon: ICONS[id],
    count: id === "plansToCheck" ? plansWaiting : 0,
  }));

/** The links of the person and the address of the active one, for the sidebar and the app bar. */
export function useNavItems(pathname: string): { items: NavItem[]; current: string } {
  const me = useNavUser(pathname);
  // Real plans from the API, and the sample queue of the Architect panel, which has a label there.
  const realWaiting = usePlansWaiting(!!me && MENU[me.role].includes("plansToCheck"), pathname);
  const waiting = realWaiting;
  // Undefined while we ask who it is: an empty menu for a moment, never the menu of somebody else.
  const items = me ? roleItems(me.role, waiting) : me === null ? visitor : [];
  const active = me && activeModule(me.role, pathname);
  return { items, current: active ? address(active) : pathname };
}

/** The menu of a wide screen: icons, and the names while it is open. A phone has the app bar (app-bar.tsx). */
export function SidebarNav({ items, current, rail }: { items: NavItem[]; current: string; rail: Rail }) {
  const { open, over, onToggle, zone } = rail;
  const slides = "transition-[translate] duration-(--duration-slow) ease-(--ease-emphasized)";
  return (
    <div className={cn("relative hidden shrink-0 md:block", open && !over ? "w-sidebar" : "w-sidebar-collapsed")}>
      {/* The outer part slides out and cuts off the names. The inner part slides the other way, so the icons stay. */}
      <div
        className={cn(
          "absolute inset-y-0 start-0 z-40 w-sidebar overflow-hidden",
          slides,
          !open && "translate-x-[calc(var(--spacing-sidebar-collapsed)-var(--spacing-sidebar))] rtl:translate-x-[calc(var(--spacing-sidebar)-var(--spacing-sidebar-collapsed))]"
        )}
      >
        <nav
          {...zone}
          className={cn(
            "flex h-full flex-col gap-1 overflow-x-hidden overflow-y-auto px-3 py-4",
            slides,
            open ? "w-sidebar" : "w-sidebar-collapsed translate-x-[calc(var(--spacing-sidebar)-var(--spacing-sidebar-collapsed))] rtl:translate-x-[calc(var(--spacing-sidebar-collapsed)-var(--spacing-sidebar))]"
          )}
        >
          {/* A touch screen has no mouse to open the menu with. */}
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={t(open ? "menu.collapse" : "menu.expand")}
            className="hidden size-12 shrink-0 place-items-center rounded-full text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:grid"
          >
            {open ? <PanelLeftClose className="size-5" /> : <PanelLeftOpen className="size-5" />}
          </button>
          <ul className="flex flex-col gap-1">
            {items.map((item) => (
              <SidebarLink key={item.href} item={item} collapsed={!open} appears active={current === item.href} />
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}

export function SidebarLink({
  item,
  collapsed,
  appears = false,
  active,
}: {
  item: NavItem;
  collapsed: boolean;
  /** The name slides in, because the menu opens. */
  appears?: boolean;
  active: boolean;
}) {
  const Icon = item.icon;

  return (
    <li>
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group/nav flex h-12 items-center gap-3 rounded-full px-3 text-sm transition-colors",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        active
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
      )}
    >
      <span className="grid size-6 shrink-0 place-items-center">
        <Icon className="size-5" />
      </span>
      {collapsed ? (
        <span className="sr-only">{item.label}</span>
      ) : (
        <>
          <span className={cn("truncate", appears && "animate-[var(--animate-rail-name)]")}>{item.label}</span>
          {!!item.count && (
            <span className="ms-auto grid size-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-medium text-accent-foreground">
              {item.count}
            </span>
          )}
          {item.addable && (
            <span
              aria-hidden
              className={cn(
                "ms-auto grid size-7 shrink-0 place-items-center rounded-full",
                "text-muted-foreground transition-colors",
                "group-hover/nav:bg-surface-2 group-hover/nav:text-foreground"
              )}
            >
              <Plus className="size-4" />
            </span>
          )}
        </>
      )}
    </Link>
    </li>
  );
}
