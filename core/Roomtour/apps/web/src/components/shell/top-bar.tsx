"use client";

import { usePathname } from "next/navigation";
import { RailBrand } from "@/components/shell/brand";
import type { Rail } from "@/components/shell/use-rail";
import { firstPage } from "@/components/shell/role-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { AccountMenu } from "@/features/auth/account-menu";
import { useNavUser } from "@/features/auth/session";
import { CreditBalance } from "@/features/F22/credit-balance";

/**
 * One bar for every role: brand, credits, theme switch, account. DESIGN.md section 16:
 * no page name, path or page action goes here. The menu of the role picks the
 * pages, so there is no view switcher.
 */
export function TopBar({ rail }: { rail?: Rail }) {
  const me = useNavUser(usePathname());
  // The brand opens the first tab of the role, the page after sign-in.
  const home = me ? firstPage(me.role) : "/";

  return (
    <header className="flex h-topbar shrink-0 items-center gap-2 px-3 md:gap-3 md:px-4">
      <RailBrand href={home} rail={rail} />
      <div className="ms-auto flex items-center gap-2">
        <CreditBalance me={me} />
        <ThemeToggle />
        <AccountMenu />
      </div>
    </header>
  );
}
