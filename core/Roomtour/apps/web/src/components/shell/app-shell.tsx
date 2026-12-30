"use client";

import { Suspense, useEffect, useRef, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AppBar } from "@/components/shell/app-bar";
import {
  address,
  firstPage,
  isBlocked,
  isOpenWhileWaiting,
  isVisitorPage,
} from "@/components/shell/role-menu";
import { SidebarNav, useNavItems } from "@/components/shell/sidebar-nav";
import { TopBar } from "@/components/shell/top-bar";
import { FRAME_ID } from "@/components/shell/behind-frame";
import { useFollowRail, useRail } from "@/components/shell/use-rail";
import { cn } from "@/lib/utils";
import { AdminTopBar } from "@/features/auth/admin-top-bar";
import { AuthGuard } from "@/features/auth/auth-guard";
import { isWaiting, useNavUser } from "@/features/auth/session";
import { knownMe } from "@/api";
import { NotForYourRole } from "@/features/F19/not-for-your-role";
import { FrontDoor } from "@/features/landing/front-door";

// Screens for a visitor who is not signed in. They have no sidebar and no top bar.
const BARE_PATHS = [
  "/login",
  "/signup",
  "/invite",
  "/forgot-password",
  "/reset-password",
  "/confirm-email",
  "/terms",
  "/privacy",
];

// A buyer opens a home with no account: /homes/<id>.
// Only this exact depth. /homes still needs sign-in.
// A share link, /s/<key>, is public too: isVisitorPage in role-menu.ts.
const PUBLIC_PATH = /^\/homes\/[^/]+\/?$/;

// Public pages that scroll the window itself, with no sidebar, no top bar and no sign-in.
const FULL_PAGE_ROUTES = ["/home-2"];

/**
 * The frame every screen sits in: black canvas, a top bar across the full width, the
 * rail under it on the left, scrolling content beside it. A screen renders only its content.
 * Below `md` there is no rail: the app bar at the bottom holds the pages.
 *
 * The Suspense is necessary: the frame reads the address, and a page with a
 * dynamic address only has it at request time.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="h-dvh bg-background" />}>
      <Gate>{children}</Gate>
    </Suspense>
  );
}

/** Decides if the page needs a sign-in, and if it gets the frame. */
function Gate({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  if (FULL_PAGE_ROUTES.includes(pathname)) return children;
  if (BARE_PATHS.includes(pathname) || isVisitorPage(pathname)) {
    return <div className="flex h-dvh flex-col overflow-y-auto bg-background">{children}</div>;
  }
  const frame = <Frame pathname={pathname}>{children}</Frame>;
  if (PUBLIC_PATH.test(pathname)) return frame;
  // Every other screen needs a signed-in person.
  // At "/" a visitor sees the landing page in place of the sign-in.
  // Always the same wrapper, so a change of page keeps the menu and the top bar.
  return (
    <FrontDoor here={pathname === "/"}>
      <AuthGuard pathname={pathname}>{frame}</AuthGuard>
    </FrontDoor>
  );
}

function Frame({ pathname, children }: { pathname: string; children: ReactNode }) {
  const page = useRef<HTMLDivElement>(null);
  const menu = useRail(page, pathname);
  useFollowRail(page, menu.open, menu.over);
  const me = useNavUser(pathname);
  const { items, current } = useNavItems(pathname);
  const isAdminArea = pathname.startsWith("/admin");
  const router = useRouter();

  // The newest answer of the API. `me` is one page behind just after an approval.
  const waiting = isWaiting(knownMe() ?? me);
  // A business that waits for approval stays on its own page, also from "/", the brand or a link.
  const mustWait = waiting && !PUBLIC_PATH.test(pathname) && !isOpenWhileWaiting(pathname);
  const blocked = !!me && isBlocked(me.role, pathname);
  // "/" is the plan list. A role without plans goes to its own first page instead,
  // and so does a role whose first page is the Overview (owner and admin).
  const elsewhere =
    pathname === "/" && !!me && (blocked || firstPage(me.role) === address("overview"));
  useEffect(() => {
    if (mustWait) router.replace("/pending");
    else if (elsewhere && me) router.replace(firstPage(me.role));
  }, [mustWait, elsewhere, me, router]);
  // The buyer holds the device of the seller (F14), so the menu and the other buyers are not in reach.
  const isHandover = useSearchParams().has("handover") && pathname.startsWith("/bookings/");
  // The plan offer is a step before the app, like the wait for the approval.
  const hasMenu = !waiting && !isHandover && pathname !== "/choose-plan";

  const rail = hasMenu ? menu : undefined;

  return (
    // The bar has no fill and no line, so a page can draw one background behind the frame:
    // behind-frame.tsx. `isolate` keeps it above the canvas.
    <div id={FRAME_ID} className="relative isolate flex h-dvh flex-col overflow-hidden bg-background">
      {/* The left side has its own colour from the logo to the bottom. It slides with the page. */}
      {hasMenu && (
        <div
          aria-hidden
          className={cn(
            "absolute inset-y-0 start-0 z-40 hidden w-sidebar border-e border-sidebar-border bg-sidebar md:block",
            "transition-[translate] duration-(--duration-slow) ease-(--ease-emphasized)",
            menu.open && menu.over && "shadow-float",
            !menu.open && "translate-x-[calc(var(--spacing-sidebar-collapsed)-var(--spacing-sidebar))] rtl:translate-x-[calc(var(--spacing-sidebar)-var(--spacing-sidebar-collapsed))]"
          )}
        />
      )}
      {isHandover ? null : isAdminArea ? <AdminTopBar rail={rail} /> : <TopBar rail={rail} />}
      <div className="flex min-h-0 flex-1">
        {rail && (
          <SidebarNav
            items={items}
            current={current}
            rail={rail}
          />
        )}
        <div ref={page} className="flex min-h-0 min-w-0 flex-1 origin-right flex-col overflow-y-auto pt-4">
          {mustWait || elsewhere ? null : blocked ? <NotForYourRole role={me.role} /> : children}
        </div>
      </div>
      {hasMenu && items.length > 0 && <AppBar items={items} current={current} pathname={pathname} />}
    </div>
  );
}
