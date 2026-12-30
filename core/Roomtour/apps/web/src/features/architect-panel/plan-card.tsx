"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Trash2, TriangleAlert } from "lucide-react";
import { deletePlan, getPlan, type Plan, type PlanSummary, type Project } from "@/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { PLAN_STATUS } from "@/features/plan-to-home/my-homes";
import { PlanPage } from "@/features/plan-to-home/parts/plan-page";
import { planHref } from "@/features/plan-to-home/scope";
import { DeleteDialog } from "@/features/projects/delete-dialog";
import { PlanProject } from "@/features/projects/plan-project";
import { en } from "@/i18n/en";
import { cn } from "@/lib/utils";

const t = en.projects;
const dateText = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** What a click on the card does. */
const NEXT: Record<PlanSummary["status"], string> = {
  reading: t.seeReading,
  check: t.checkPlan,
  ready: t.openIn3d,
  failed: t.seeWhy,
};

/** One plan, with its drawing cut out of the file. The whole card opens its next step. */
export function PlanCard({
  plan,
  projects,
  onChanged,
}: {
  plan: PlanSummary;
  projects: Project[] | null;
  onChanged: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const status = PLAN_STATUS[plan.status];

  return (
    <article className="interactive panel relative flex h-full flex-col overflow-hidden">
      <Sheet plan={plan} />
      <div className="flex flex-1 items-start gap-2 p-4 pb-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="text-sm">
            {/* The link covers the card. Delete lies on top of it. */}
            <Link
              href={planHref(plan)}
              className="block truncate outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
            >
              {plan.name}
            </Link>
          </h3>
          <p className="truncate text-xs text-muted-foreground">
            {en.architectHome.updated(dateText.format(new Date(plan.updatedAt)))}
          </p>
          {plan.status === "failed" && plan.message && (
            <p className="line-clamp-2 text-sm text-muted-foreground">{plan.message}</p>
          )}
        </div>
        {plan.canEdit && (
          <Button
            variant="ghost"
            size="icon"
            className="relative size-control shrink-0 rounded-full text-muted-foreground hover:text-destructive"
            aria-label={`${t.delete}: ${plan.name}`}
            title={t.delete}
            onClick={() => setDeleting(true)}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pb-4">
        <PlanProject plan={plan} projects={projects} onChanged={onChanged} />
        <span aria-hidden className="ml-auto flex h-10 items-center gap-1.5 text-sm font-medium">
          {NEXT[plan.status]}
          <ArrowRight className="size-4" />
        </span>
      </div>
      <span role="status" className="absolute top-3 left-3 rounded-full bg-background">
        <span className={cn("block rounded-full px-2.5 py-1 text-xs font-medium", status.tone)}>{status.text}</span>
      </span>
      <DeleteDialog
        title={t.deletePlanTitle(plan.name)}
        text={t.deletePlanText}
        open={deleting}
        onOpenChange={setDeleting}
        onDelete={async () => {
          await deletePlan(plan.id);
          onChanged();
        }}
      />
    </article>
  );
}

/** The drawing itself, not the cover of the brochure. The server has it only after the reading. */
function Sheet({ plan }: { plan: PlanSummary }) {
  const isRead = plan.status === "check" || plan.status === "ready";
  const [full, setFull] = useState<Plan | null>(null);
  const [failed, setFailed] = useState(false);

  // The list has no pages and no crop, so each card asks for its own plan.
  useEffect(() => {
    if (!isRead) return;
    let open = true;
    getPlan(plan.id).then(
      (answer) => open && setFull(answer),
      // Without the picture, the card still opens the plan.
      () => open && setFailed(true)
    );
    return () => {
      open = false;
    };
  }, [isRead, plan.id, plan.updatedAt]);

  // Nothing selected yet: the first plan that we found.
  const drawing = full?.choices[full.choice ?? 0];
  return (
    <div className="blueprint grid aspect-video items-center overflow-hidden border-b border-border bg-surface-2 text-muted-foreground">
      {full && drawing ? (
        <PlanPage plan={full} choice={drawing} className="rounded-none" />
      ) : isRead && !failed && !full ? (
        <Skeleton className="size-full rounded-none" />
      ) : plan.status === "reading" ? (
        <Spinner aria-hidden className="size-6 justify-self-center" />
      ) : plan.status === "failed" ? (
        <TriangleAlert aria-hidden className="size-6 justify-self-center" />
      ) : null}
    </div>
  );
}
