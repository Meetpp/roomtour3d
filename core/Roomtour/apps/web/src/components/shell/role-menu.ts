import type { Role } from "@/api";
// A relative path with .ts, so that node --test can load it.
import { can } from "../../lib/permissions.ts";

/**
 * The modules of each role, and their addresses. The menu and the "not for your
 * role" page both read this file. It only picks the screen: the server checks
 * each request again.
 */
const ADDRESS = {
  overview: "/overview",
  today: "/today",
  // The plan list is the home of the app. Agent, buyer and platform admin are sent to their first page.
  plansToCheck: "/",
  projects: "/projects",
  projectsToShare: "/projects",
  myHomes: "/projects",
  savedHomes: "/my-homes",
  leads: "/leads",
  myLeads: "/leads",
  bookings: "/bookings",
  myBookings: "/my-bookings",
  team: "/team",
  myAgents: "/team",
  activity: "/activity",
  payment: "/billing",
  myResults: "/results",
  compare: "/compare",
  images: "/images",
  adminOverview: "/admin/overview",
  requests: "/admin/approvals",
  businesses: "/admin/businesses",
  payments: "/admin/payments",
  planReading: "/admin/plan-reading",
  privacyPolicy: "/admin/policy",
  security: "/admin/security",
  settings: "/settings",
} as const;

export type ModuleId = keyof typeof ADDRESS;

const OWNER: ModuleId[] = [
  "overview", "projects", "leads", "bookings", "team", "activity", "payment", "settings",
];

/** The first module is the first page of the role. */
export const MENU: Record<Role, ModuleId[]> = {
  owner: OWNER,
  admin: OWNER,
  architect: ["plansToCheck", "projects", "settings"],
  executive: ["today", "plansToCheck", "leads", "projects", "bookings", "myAgents", "activity", "settings"],
  agent: ["today", "projectsToShare", "myLeads", "myResults", "settings"],
  buyer: ["savedHomes", "compare", "myBookings", "settings"],
  // A person who signs up on a shared link gets this role, so a buyer compares units from here (F12).
  individual: ["plansToCheck", "myHomes", "compare", "images", "settings"],
  platform_admin: ["adminOverview", "requests", "businesses", "payments", "planReading", "privacyPolicy", "security", "settings"],
};

/** A phone has room for this many tabs in the app bar. */
const APP_BAR_TABS = 5;

/** The tabs of the app bar. When not all fit, "More" takes the last place and holds the rest. */
export function splitForAppBar<T>(items: T[]): { tabs: T[]; more: T[] } {
  const shown = items.length > APP_BAR_TABS ? APP_BAR_TABS - 1 : items.length;
  return { tabs: items.slice(0, shown), more: items.slice(shown) };
}

/** Modules that a role opens from the account menu. They are not in its side menu (F22). */
const FROM_ACCOUNT_MENU: Partial<Record<Role, ModuleId[]>> = { individual: ["payment"] };

export const isInAccountMenu = (role: Role, id: ModuleId): boolean => !!FROM_ACCOUNT_MENU[role]?.includes(id);

export const address = (id: ModuleId): string => ADDRESS[id];

/** The first tab of the role: the page after sign-in, and where the brand leads. */
export const firstPage = (role: Role): string => ADDRESS[MENU[role][0]];

/** The settings tab. Every role has the same one. The account menu opens it. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const settingsPage = (role: Role): string => ADDRESS.settings;

/** Pages with an address of their own that belong to a module. */
const BELONGS_TO: Record<string, string> = {
  "/invitations": "/team",
};

const isBelow = (pathname: string, parent: string) =>
  pathname === parent || pathname.startsWith(`${parent}/`);

/** The module of this page, for this role. The longest address is the closest one. */
export function activeModule(role: Role, pathname: string): ModuleId | undefined {
  const page = BELONGS_TO[pathname] ?? pathname;
  return [...MENU[role], ...(FROM_ACCOUNT_MENU[role] ?? [])]
    .filter((id) => isBelow(page, ADDRESS[id]))
    .sort((a, b) => ADDRESS[b].length - ADDRESS[a].length)[0];
}

/** The pages that add (the first page) or correct a plan. One sends the person to the next, so all of them are open or none. */
const PLAN_PAGES = ["/", "/check"];

/** The page belongs to a module, but not to one of this role. */
export function isBlocked(role: Role, pathname: string): boolean {
  if (PLAN_PAGES.some((page) => isBelow(pathname, page))) return !can(role, "edit_plan");
  const page = BELONGS_TO[pathname] ?? pathname;
  return (
    Object.values(ADDRESS).some((parent) => isBelow(page, parent)) && !activeModule(role, pathname)
  );
}

/** What a business that waits for approval can open: its own page and the account of the person. */
const OPEN_WHILE_WAITING = ["/pending", "/account", "/settings"];

export const isOpenWhileWaiting = (pathname: string): boolean =>
  OPEN_WHILE_WAITING.some((page) => isBelow(pathname, page));

/** A page for a visitor who may have no account. It never shows the menu of the team. */
export const isVisitorPage = (pathname: string) => pathname.startsWith("/s/");

// "/" has its own page (src/app/page.tsx), so the page for modules in work never gets it.
export const MODULE_ADDRESSES: string[] = [...new Set(Object.values(ADDRESS))].filter((page) => page !== "/");
export const isModule = (pathname: string) => MODULE_ADDRESSES.includes(pathname);
