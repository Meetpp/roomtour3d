"use client";

import Link from "next/link";
import { CircleUser, LogOut } from "lucide-react";
import { RailBrand } from "@/components/shell/brand";
import type { Rail } from "@/components/shell/use-rail";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { en } from "@/i18n/en";
import { useMe } from "./session";

const t = en.auth;

/** The top bar of the admin screens. */
export function AdminTopBar({ rail }: { rail?: Rail }) {
  const { me, signOut } = useMe();

  return (
    <header className="flex h-topbar shrink-0 items-center gap-2 px-3 md:gap-3 md:px-4">
      <RailBrand href="/admin/overview" rail={rail} nameClassName="hidden sm:block" />
      <span className="min-w-0 truncate text-sm text-muted-foreground">{t.adminTitle}</span>
      <div className="ms-auto flex items-center gap-2">
        {me && <span className="hidden text-sm text-muted-foreground sm:inline">{me.email}</span>}
        <ThemeToggle />
        <Button
          variant="ghost"
          size="icon"
          className="size-control rounded-full"
          aria-label={t.accountTitle}
          nativeButton={false}
          render={<Link href="/account" />}
        >
          <CircleUser className="size-5" />
        </Button>
        <Button variant="ghost" className="h-9 rounded-full px-3" onClick={signOut}>
          <LogOut />
          {t.signOut}
        </Button>
      </div>
    </header>
  );
}
