"use client";

import { LayoutPanelLeft } from "lucide-react";
import { IconHeading } from "@/components/icon-heading";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PlanErrorAlert } from "@/features/plan-to-home/parts/plan-error";
import { usePlans } from "@/features/plan-to-home/use-plans";
import { ListPager } from "@/components/list-pager";
import { useListParams } from "@/hooks/use-list-params";
import { PlanRow } from "@/features/projects/plan-row";
import { AddPlanButton } from "./add-plan";
import { PAGE } from "./parts";

export function QueueScreen() {
  const list = useListParams();
  const { plans, total, error, load } = usePlans(list.query, list.toPage);

  return (
    <div className={PAGE}>
      <IconHeading
        icon={LayoutPanelLeft}
        title="Plans"
        text="We read each plan in the background. You compare the values with the original plan, and then you create the 3D view."
        action={<AddPlanButton className="h-10 px-5" />}
      />

      {error && !plans ? (
        <PlanErrorAlert error={error} title="We could not load your plans">
          <Button variant="outline" onClick={load}>Try again</Button>
        </PlanErrorAlert>
      ) : !plans ? (
        <ul aria-label="Loading your plans" className="panel divide-y divide-border overflow-hidden">
          {[0, 1].map((index) => (
            <li key={index} className="flex items-center gap-3 px-4 py-3">
              <Skeleton className="size-control rounded-full" />
              <Skeleton className="h-4 flex-1 rounded-full" />
            </li>
          ))}
        </ul>
      ) : plans.length ? (
        <ul className="panel divide-y divide-border overflow-hidden">
          {plans.map((plan) => (
            <PlanRow key={plan.id} plan={plan} onDeleted={load} />
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-border-strong px-4 py-10 text-center text-sm text-muted-foreground">
          No plan waits for you. Add the PDF of a floor plan to start.
        </p>
      )}
      {plans && <ListPager list={list} total={total} />}
    </div>
  );
}
