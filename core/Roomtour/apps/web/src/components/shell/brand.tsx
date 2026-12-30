import Link from "next/link";
import { Logo, LogoName } from "@/components/shell/logo";
import type { Rail } from "@/components/shell/use-rail";
import { cn } from "@/lib/utils";

/** The logo and the name, at the top left of the app. */
export function Brand({
  href,
  className,
  nameClassName,
}: {
  href: string;
  className?: string;
  nameClassName?: string;
}) {
  return (
    <Link
      href={href}
      aria-label="Room Tour 3D, first page"
      className={cn(
        "flex h-control shrink-0 items-center gap-2.5 rounded-lg text-foreground",
        "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        className
      )}
    >
      <Logo />
      <LogoName className={nameClassName} />
    </Link>
  );
}

/** The logo at the top of the menu. A closed menu shows only the mark; the name comes when it opens. */
export function RailBrand({ href, rail, nameClassName }: { href: string; rail?: Rail; nameClassName?: string }) {
  if (!rail) return <Brand href={href} nameClassName={nameClassName} />;
  return (
    // As wide as the menu, less the padding of the bar.
    <div className={cn("relative z-40 shrink-0", rail.open && !rail.over ? "md:w-[calc(var(--spacing-sidebar)-1rem)]" : "md:w-14")}>
      <div {...rail.zone} className={cn("flex h-topbar items-center md:-ms-4 md:ps-4", rail.open ? "md:w-sidebar" : "md:w-sidebar-collapsed")}>
        <Brand
          href={href}
          nameClassName={cn(nameClassName, rail.open ? "md:animate-[var(--animate-rail-name)]" : "md:hidden")}
        />
      </div>
    </div>
  );
}
