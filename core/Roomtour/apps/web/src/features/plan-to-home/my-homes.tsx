"use client";

import Link from "next/link";
import { Boxes, FileText, Heart, Plus } from "lucide-react";
import { IconHeading } from "@/components/icon-heading";
import { cn } from "@/lib/utils";
import type { PlanSummary } from "@/api";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { AddPlanButton } from "@/features/architect-panel/add-plan";
import { PlanErrorAlert } from "./parts/plan-error";
import { planHref } from "./scope";
import { usePlans } from "./use-plans";
import { ListPager } from "@/components/list-pager";
import { GRID_SIZES, useListParams } from "@/hooks/use-list-params";

// A state is a status, so it takes a status colour, and the word is always beside it.
export const PLAN_STATUS: Record<PlanSummary["status"], { text: string; tone: string }> = {
  reading: { text: "Reading", tone: "bg-accent-3-muted text-accent-3" },
  check: { text: "Check the plan", tone: "bg-warning/15 text-warning" },
  ready: { text: "3D ready", tone: "bg-success/15 text-success" },
  failed: { text: "Failed", tone: "bg-destructive/15 text-destructive" },
};

const dateText = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** The plans of the signed-in person and their business, from GET /plans. */
export function MyHomes() {
  const list = useListParams({ sizes: GRID_SIZES });
  const { plans, total, error, load } = usePlans(list.query, list.toPage);

  return (
    <div className="mx-auto w-full max-w-content flex-1 px-6 pt-2 pb-10">
      <div className="mb-6">
        <IconHeading
          icon={Heart}
          title="My homes"
          text="A floor plan becomes a home a buyer can walk through."
          action={
            <AddPlanButton>
              <Plus className="size-4" />
              Upload a plan
            </AddPlanButton>
          }
        />
      </div>

      {error && !plans ? (
        <PlanErrorAlert error={error} title="We could not load your homes">
          <Button variant="outline" onClick={load}>Try again</Button>
        </PlanErrorAlert>
      ) : !plans ? (
        <ul aria-label="Loading your homes" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <li key={index}>
              <Skeleton className="h-32 w-full rounded-2xl" />
            </li>
          ))}
        </ul>
      ) : plans.length === 0 ? (
        <Empty className="panel">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Boxes />
            </EmptyMedia>
            <EmptyTitle>No homes yet</EmptyTitle>
            <EmptyDescription>
              Upload a floor plan. We read the rooms, you check them, and the home opens in 3D.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {plans.map((plan, index) => (
            <li key={plan.id} style={{ "--stagger-index": Math.min(index, 5) } as React.CSSProperties}>
              <HomeCard plan={plan} />
            </li>
          ))}
        </ul>
      )}

      {plans && <ListPager list={list} total={total} className="mt-6" />}
    </div>
  );
}

function HomeCard({ plan }: { plan: PlanSummary }) {
  const status = PLAN_STATUS[plan.status];
  return (
    <Link
      href={planHref(plan)}
      className="interactive panel flex h-full min-h-32 flex-col gap-4 p-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-control shrink-0 place-items-center rounded-full bg-surface-2 text-muted-foreground">
          {plan.status === "ready" ? <Boxes className="size-5" /> : <FileText className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{plan.name}</p>
          <p className="truncate text-xs text-muted-foreground">Updated {dateText.format(new Date(plan.updatedAt))}</p>
        </div>
      </div>
      {plan.status === "failed" && plan.message && (
        <p className="line-clamp-2 text-sm text-muted-foreground">{plan.message}</p>
      )}
      <span className={cn("mt-auto self-start rounded-full px-2.5 py-1 text-xs font-medium", status.tone)}>
        {status.text}
      </span>
    </Link>
  );
}
