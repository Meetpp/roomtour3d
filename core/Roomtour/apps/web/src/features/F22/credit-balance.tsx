"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Coins, TriangleAlert } from "lucide-react";
import { getCreditCost, onCreditsChange, type CreditCost, type Me } from "@/api";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { isWaiting } from "@/features/auth/session";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { t } from "@/messages";
import { creditsText } from "./edit-values";

/** The credits that are left, in the top bar. Only for the roles that can use credits: the API refuses the others. */
export function CreditBalance({ me }: { me: Me | null | undefined }) {
  if (!me || !can(me.role, "edit_plan") || isWaiting(me)) return null;
  return <Balance key={`${me.id} ${me.organization?.id}`} business={me.organization?.name} />;
}

function Balance({ business }: { business?: string }) {
  const pathname = usePathname();
  const [answer, setAnswer] = useState<CreditCost | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  // Again on each page, after an action that uses credits, and when the person comes back to this tab.
  useEffect(() => {
    let newest = 0;
    const load = () => {
      const mine = ++newest;
      // The 3D view is the usual next step, so its cost tells when the credits are low.
      getCreditCost("create_3d").then(
        (now) => {
          if (mine !== newest) return;
          setAnswer(now);
          setFailed(false);
        },
        (cause) => {
          console.error("We could not read the credits.", cause);
          if (mine === newest) setFailed(true);
        },
      );
    };
    const again = () => document.visibilityState === "visible" && load();
    load();
    const stop = onCreditsChange(load);
    document.addEventListener("visibilitychange", again);
    return () => {
      newest = -1;
      stop();
      document.removeEventListener("visibilitychange", again);
    };
  }, [pathname]);

  // With no answer at all there is no number to show. After a later failure, the last number stays.
  if (!answer) return failed ? null : <Skeleton className="h-control w-20 shrink-0 rounded-full" />;

  const left = answer.left.toLocaleString("en-US");
  const low = answer.left < answer.cost;
  const Icon = low ? TriangleAlert : Coins;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={t(low ? "credits.nav.low" : "credits.nav", { left })}
        className={cn(
          "flex h-control shrink-0 items-center gap-2 rounded-full border border-border bg-surface-1 px-3 text-sm",
          "transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        )}
      >
        <Icon aria-hidden className={cn("size-4 shrink-0", low ? "text-warning" : "text-muted-foreground")} />
        <span className="font-medium tabular-nums">{left}</span>
        <span className="hidden text-muted-foreground sm:inline">{t("credits.nav.word")}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="gap-4 rounded-2xl p-4 shadow-overlay">
        <div className="flex items-center gap-3">
          <span className="grid size-control shrink-0 place-items-center rounded-full bg-surface-2">
            <Coins aria-hidden className="size-5 text-muted-foreground" />
          </span>
          <div className="min-w-0">
            <PopoverTitle className="truncate text-sm font-normal text-muted-foreground">
              {business ?? t("billing.credits")}
            </PopoverTitle>
            <p>
              <span className="text-xl font-medium tracking-tight tabular-nums">{left}</span>{" "}
              <span className="text-muted-foreground">{t("billing.credits.left")}</span>
            </p>
          </div>
        </div>
        {low && (
          <p className="flex items-start gap-2 rounded-lg bg-warning/10 p-3">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            <span className="min-w-0">{t("credits.low", { cost: creditsText(answer.cost) })}</span>
          </p>
        )}
        <PopoverDescription>
          {t("credits.about")} {business && `${t("billing.plan.free.enterprise")}.`} {!answer.can_buy && t("credits.ask")}
        </PopoverDescription>
        {answer.can_buy && (
          <Button variant="outline" nativeButton={false} render={<Link href="/billing" />} onClick={() => setOpen(false)}>
            {t("credits.buy")}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
