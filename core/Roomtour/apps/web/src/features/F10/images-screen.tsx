"use client";

import Link from "next/link";
import { Clapperboard } from "lucide-react";
import { ListPager } from "@/components/list-pager";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { AddPlanButton } from "@/features/architect-panel/add-plan";
import { PlanErrorAlert } from "@/features/plan-to-home/parts/plan-error";
import { usePlans } from "@/features/plan-to-home/use-plans";
import { GRID_SIZES, useListParams } from "@/hooks/use-list-params";
import { en } from "@/i18n/en";

const t = en.clips.page;
const GRID = "grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3";

/** "Images and clips": each home with a 3D view. A home opens on its section "Images". */
export function ImagesScreen() {
  const list = useListParams({ sizes: GRID_SIZES, status: "ready" });
  const { plans, total, error, load } = usePlans(list.query, list.toPage);

  return (
    <div className="mx-auto w-full max-w-content flex-1 px-6 pt-2 pb-10">
      <div className="mb-6 space-y-1">
        <h1 className="text-2xl">{t.title}</h1>
        <p className="text-sm text-muted-foreground">{t.text}</p>
      </div>
      {error && !plans ? (
        <PlanErrorAlert error={error} title={t.loadFailed}>
          <Button variant="outline" onClick={load}>{t.retry}</Button>
        </PlanErrorAlert>
      ) : !plans ? (
        <ul aria-label={t.loading} className={GRID}>
          {[0, 1, 2].map((index) => <li key={index}><Skeleton className="h-24 w-full rounded-2xl" /></li>)}
        </ul>
      ) : plans.length === 0 ? (
        <Empty className="panel">
          <EmptyHeader>
            <EmptyMedia variant="icon"><Clapperboard /></EmptyMedia>
            <EmptyTitle>{t.emptyTitle}</EmptyTitle>
            <EmptyDescription>{t.emptyText}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <AddPlanButton>{t.upload}</AddPlanButton>
          </EmptyContent>
        </Empty>
      ) : (
        <ul className={GRID}>
          {plans.map((plan) => (
            <li key={plan.id}>
              <Link href={`/view?plan=${encodeURIComponent(plan.id)}&show=images`}
                className="interactive panel flex min-h-24 items-center gap-3 p-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                <span className="grid size-control shrink-0 place-items-center rounded-full bg-surface-2 text-muted-foreground"><Clapperboard className="size-5" /></span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{plan.name}</span>
                  <span className="block text-sm text-muted-foreground">{t.open}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {plans && <ListPager list={list} total={total} className="mt-6" />}
    </div>
  );
}
