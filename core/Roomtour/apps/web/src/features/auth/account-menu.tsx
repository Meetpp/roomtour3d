"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CircleHelp, CircleUser, CreditCard, LogOut, Settings } from "lucide-react";
import { logout } from "@/api";
import { HelpDialog } from "@/components/shell/help-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { address, isInAccountMenu, settingsPage } from "@/components/shell/role-menu";
import { en } from "@/i18n/en";
import { AccountPicture } from "./account-picture";
import { errorText, useNavUser } from "./session";

const t = en.auth;

// The menu component paints a hovered row in the accent colour. The variants must match its own, or its
// text colour wins and the icon turns dark on a dark row.
const item =
  "h-10 cursor-pointer gap-3 rounded-full px-3 focus:bg-surface-hover focus:text-foreground not-data-[variant=destructive]:focus:**:text-foreground";

/**
 * The person and everything about them: settings, help and the way out.
 * A buyer with a shared link has no account, and gets help only.
 */
export function AccountMenu() {
  const router = useRouter();
  const pathname = usePathname();
  const me = useNavUser(pathname);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (me === undefined) return <Skeleton className="size-control shrink-0 rounded-full" />;

  const name = me?.name ?? "Guest";
  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await logout();
      router.replace("/login");
    } catch (cause) {
      setError(errorText(cause));
      setBusy(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t.account(name)}
          className="grid size-control shrink-0 place-items-center rounded-full transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <AccountPicture id={me?.id ?? "guest"} name={name} className="size-9" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64 rounded-2xl p-2 shadow-overlay">
          <div className="space-y-1 px-3 py-2 select-none">
            <p className="text-sm font-medium break-words">{name}</p>
            {me && (
              <>
                <p className="text-xs break-all text-muted-foreground">{me.email}</p>
                <p className="text-xs break-words text-muted-foreground">
                  {[t.roles[me.role], ...me.organizations.map((business) => business.name)].join(" · ")}
                </p>
              </>
            )}
          </div>
          <DropdownMenuSeparator />
          {me && (
            <DropdownMenuItem className={item} render={<Link href="/account" />}>
              <CircleUser className="size-5" />
              {t.accountTitle}
            </DropdownMenuItem>
          )}
          {me && isInAccountMenu(me.role, "payment") && (
            <DropdownMenuItem className={item} render={<Link href={address("payment")} />}>
              <CreditCard className="size-5" />
              {en.access.menu.payment}
            </DropdownMenuItem>
          )}
          {me && (
            <DropdownMenuItem className={item} render={<Link href={settingsPage(me.role)} />}>
              <Settings className="size-5" />
              Settings
            </DropdownMenuItem>
          )}
          <DropdownMenuItem className={item} onClick={() => setHelp(true)}>
            <CircleHelp className="size-5" />
            Help
          </DropdownMenuItem>
          {me && (
            <>
              <DropdownMenuSeparator />
              {/* The menu stays open, so an error has a place to show. */}
              <DropdownMenuItem
                closeOnClick={false}
                disabled={busy}
                className={item}
                onClick={signOut}
              >
                <LogOut className="size-5" />
                {busy ? t.working : t.signOut}
              </DropdownMenuItem>
            </>
          )}
          {error && (
            <p role="alert" className="px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <HelpDialog open={help} onOpenChange={setHelp} />
    </>
  );
}
