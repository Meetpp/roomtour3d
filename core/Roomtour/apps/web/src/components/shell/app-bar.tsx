"use client";

import { useState } from "react";
import Link from "next/link";
import { Ellipsis, type LucideIcon } from "lucide-react";
import { splitForAppBar } from "@/components/shell/role-menu";
import { SidebarLink, type NavItem } from "@/components/shell/sidebar-nav";
import {
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";

const TAB = cn(
  "group/tab flex h-full w-full min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1",
  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
);

type AppBarProps = { items: NavItem[]; current: string; pathname: string };

/**
 * The menu of a phone: a bar at the bottom of the frame, below `md` only. It shows the
 * first pages of the role. The rest is in a sheet that opens from "More".
 * It is part of the frame and not fixed over it, so it never covers a page.
 */
export function AppBar({ items, current, pathname }: AppBarProps) {
  // The sheet belongs to the address it was opened on, so a new page closes it.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const { tabs, more } = splitForAppBar(items);
  const open = openAt === pathname;

  return (
    <nav
      data-slot="app-bar"
      aria-label={en.access.appBar.label}
      className="h-appbar shrink-0 border-t border-sidebar-border bg-sidebar px-1 py-1 select-none md:hidden"
    >
      <ul className="flex h-full">
        {tabs.map((item) => {
          const active = current === item.href;
          return (
            <li key={item.href} className="min-w-0 flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                aria-label={item.count ? `${item.label}, ${item.count}` : item.label}
                className={TAB}
              >
                <TabFace
                  icon={item.icon}
                  label={item.shortLabel ?? item.label}
                  count={item.count}
                  active={active}
                />
              </Link>
            </li>
          );
        })}
        {more.length > 0 && (
          <li className="min-w-0 flex-1">
            <Drawer
              showSwipeHandle
              open={open}
              onOpenChange={(next) => setOpenAt(next ? pathname : null)}
            >
              <DrawerTrigger className={TAB}>
                <TabFace
                  icon={Ellipsis}
                  label={en.access.appBar.more}
                  active={open || more.some((item) => item.href === current)}
                />
              </DrawerTrigger>
              {/* The handle has the colour of the sheet by default, so nobody sees it. */}
              <DrawerContent className="*:data-[slot=drawer-swipe-handle]:after:bg-border-strong md:hidden">
                <DrawerTitle className="px-6 py-2 select-none">{en.access.appBar.more}</DrawerTitle>
                <ul
                  className="flex min-h-0 flex-col gap-1 overflow-y-auto px-3 pb-4 select-none"
                  onClick={(event) => {
                    // A tap on the page that is already open closes the sheet too.
                    if ((event.target as HTMLElement).closest("a")) setOpenAt(null);
                  }}
                >
                  {more.map((item) => (
                    <SidebarLink
                      key={item.href}
                      item={item}
                      collapsed={false}
                      active={current === item.href}
                    />
                  ))}
                </ul>
              </DrawerContent>
            </Drawer>
          </li>
        )}
      </ul>
    </nav>
  );
}

/** The icon on its pill, and the word under it. The pill grows when the tab becomes active. */
function TabFace({
  icon: Icon,
  label,
  count,
  active,
}: {
  icon: LucideIcon;
  label: string;
  count?: number;
  active: boolean;
}) {
  return (
    <>
      <span
        className={cn(
          "relative grid h-8 w-14 place-items-center transition-[transform,color] duration-(--duration-instant) ease-standard group-active/tab:scale-90",
          active ? "text-sidebar-accent-foreground" : "text-muted-foreground"
        )}
      >
        <span
          aria-hidden
          className={cn(
            "absolute inset-0 rounded-full bg-sidebar-accent transition-[transform,opacity] duration-(--duration-base) ease-emphasized",
            active ? "scale-x-100 opacity-100" : "scale-x-50 opacity-0"
          )}
        />
        <Icon className="relative size-5" />
        {!!count && (
          <span className="absolute top-0 right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-xs leading-none font-medium text-accent-foreground">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </span>
      <span
        className={cn(
          "max-w-full truncate text-xs",
          active ? "font-medium text-foreground" : "text-muted-foreground"
        )}
      >
        {label}
      </span>
    </>
  );
}
