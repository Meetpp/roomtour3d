"use client";

import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from "react";
import { LayoutPanelLeft } from "lucide-react";
import { getProjects, type PlanSummary, type Project } from "@/api";
import { ListPager } from "@/components/list-pager";
import { BehindFrame } from "@/components/shell/behind-frame";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PLAN_STATUS } from "@/features/plan-to-home/my-homes";
import { PlanErrorAlert } from "@/features/plan-to-home/parts/plan-error";
import { usePlans } from "@/features/plan-to-home/use-plans";
import { GRID_SIZES, useListParams } from "@/hooks/use-list-params";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { PlanBackground } from "./plan-background";
import { PlanCard } from "./plan-card";
import { PlanComposer, usePlanFile } from "./plan-composer";

const t = en.architectHome;
const GRID = "grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3";
const FILTERS: ("" | PlanSummary["status"])[] = ["", "check", "ready", "failed"];

/** Cards on the screen before "Show all": two full rows of three. */
const FIRST_CARDS = 6;

const hasFile = (event: DragEvent) => event.dataTransfer.types.includes("Files");

/** The Plans page of an architect, an executive and a person who works alone: start a plan at once, with the earlier plans below. */
export function CreateHome({ name }: { name: string }) {
  const plan = usePlanFile();
  const [dragging, setDragging] = useState(false);
  // Enter and leave also fire for each element inside, so count them.
  const depth = useRef(0);

  return (
    <div
      onDragEnter={(event) => {
        if (!hasFile(event)) return;
        depth.current += 1;
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!hasFile(event)) return;
        depth.current -= 1;
        if (depth.current <= 0) setDragging(false);
      }}
      onDragOver={(event) => {
        if (hasFile(event)) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!hasFile(event)) return;
        event.preventDefault();
        depth.current = 0;
        setDragging(false);
        plan.take(event.dataTransfer.files[0]);
      }}
      className="relative -mt-4 flex min-h-0 flex-1 flex-col"
    >
      <BehindFrame>
        <PlanBackground className="fixed inset-x-0 top-0 -z-10 h-dvh w-full mask-b-from-50% mask-b-to-100%" />
      </BehindFrame>

      {/* Scrolls here and not in the frame: the content fades out under the top bar, the liquid does not. */}
      <div className="min-h-0 flex-1 overflow-y-auto mask-[linear-gradient(to_bottom,transparent,black_2rem)]">
        <section className="mx-auto flex w-full max-w-content flex-col items-center gap-8 px-4 pt-20 pb-12 sm:px-6 sm:pt-28">
          <div className="space-y-2 text-center">
            <h1 className="text-3xl text-balance sm:text-4xl">{t.title(name.trim().split(/\s+/)[0])}</h1>
            <p className="mx-auto max-w-lg text-sm text-balance text-foreground/80">{t.text}</p>
          </div>
          <PlanComposer plan={plan} />
        </section>

        <YourPlans />
      </div>

      {dragging && (
        <div className="pointer-events-none fixed inset-4 z-30 grid animate-[var(--animate-fade-in)] place-items-center rounded-3xl border-2 border-dashed border-accent bg-background/85">
          <p className="text-xl font-medium">{t.drop}</p>
        </div>
      )}
    </div>
  );
}

function YourPlans() {
  const list = useListParams({ sizes: GRID_SIZES });
  const { plans, total, error, load } = usePlans(list.query, list.toPage);
  const [projects, setProjects] = useState<Project[] | null>(null);
  // Without the projects, the cards only do not say which building they are in.
  useEffect(() => {
    let open = true;
    getProjects().then((all) => open && setProjects(all), () => {});
    return () => {
      open = false;
      setProjects(null);
    };
  }, []);
  const [showAll, setShowAll] = useState(false);
  // A link to a later page shows that whole page.
  const all = showAll || list.page > 1;
  const shown = all ? plans : plans?.slice(0, FIRST_CARDS);

  return (
    <section aria-labelledby="your-plans" className="mx-auto w-full max-w-content space-y-5 px-4 pb-16 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id="your-plans" className="text-xl">{t.plans}</h2>
          <p className="text-sm text-muted-foreground">{t.plansText}</p>
        </div>
        <div role="group" aria-label={t.filter} className="flex flex-wrap gap-1">
          {FILTERS.map((status) => (
            <Button
              key={status}
              variant="ghost"
              aria-pressed={list.status === status}
              onClick={() => list.set({ status })}
              className={cn(
                "h-10 rounded-full px-4",
                list.status === status ? "bg-surface-3" : "text-muted-foreground"
              )}
            >
              {status ? PLAN_STATUS[status].text : t.all}
            </Button>
          ))}
        </div>
      </div>

      {error && !plans ? (
        <PlanErrorAlert error={error} title={t.loadFailed}>
          <Button variant="outline" onClick={load}>{t.again}</Button>
        </PlanErrorAlert>
      ) : (
        <ul className={cn(GRID, "stagger")}>
          {!plans &&
            [0, 1, 2].map((index) => (
              <li key={index}>
                <Skeleton className="h-80 rounded-2xl" />
              </li>
            ))}
          {shown?.map((plan, index) => (
            <li key={plan.id} style={{ "--stagger-index": Math.min(index, 5) } as CSSProperties}>
              <PlanCard plan={plan} projects={projects} onChanged={load} />
            </li>
          ))}
          {plans?.length === 0 && (
            <li className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border border-border p-6 text-center text-sm text-muted-foreground sm:col-span-2 xl:col-span-3">
              <LayoutPanelLeft aria-hidden className="size-5" />
              {list.status ? t.noneInFilter : t.none}
            </li>
          )}
        </ul>
      )}
      {plans && total > FIRST_CARDS && list.page === 1 && (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            aria-expanded={all}
            className="h-10 rounded-full px-5"
            onClick={() => setShowAll(!showAll)}
          >
            {all ? t.showLess : t.showAll(total)}
          </Button>
        </div>
      )}
      {plans && all && <ListPager list={list} total={total} />}
    </section>
  );
}
