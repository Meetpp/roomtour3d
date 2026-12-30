"use client";

import Link from "next/link";
import { useState } from "react";
import { FolderMinus, LayoutPanelLeft, Trash2 } from "lucide-react";
import { changePlan, deletePlan, type PlanSummary } from "@/api";
import { notify } from "@/components/notify";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { errorText } from "@/features/auth/session";
import { planHref } from "@/features/plan-to-home/scope";
import { en } from "@/i18n/en";
import { DeleteDialog } from "./delete-dialog";

const t = en.projects;

/** The colour of each state. Always next to its word. */
export const PLAN_TONE: Record<PlanSummary["status"], string> = {
  reading: "",
  check: "bg-warning/15 text-warning",
  ready: "bg-success/15 text-success",
  failed: "bg-destructive/15 text-destructive",
};

/** One plan of the API: its state, the next step, and delete for the person who added it. */
export function PlanRow({
  plan,
  onDeleted,
  onRemoved,
}: {
  plan: PlanSummary;
  onDeleted: () => void;
  /** Shows "Take out of the project". */
  onRemoved?: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const query = `?plan=${encodeURIComponent(plan.id)}`;

  async function remove() {
    setRemoving(true);
    setError("");
    try {
      await changePlan(plan.id, { projectId: null });
      notify.success(t.removed);
      onRemoved?.();
    } catch (cause) {
      setError(errorText(cause));
      setRemoving(false);
    }
  }

  return (
    <li className="flex animate-[var(--animate-rise)] flex-wrap items-center gap-3 px-4 py-3">
      <span className="grid size-control shrink-0 place-items-center rounded-full bg-surface-2 text-muted-foreground">
        <LayoutPanelLeft aria-hidden className="size-5" />
      </span>
      <div className="min-w-32 flex-1">
        <p className="truncate text-sm font-medium">{plan.name}</p>
        {plan.status === "failed" && plan.message && <p className="text-sm text-muted-foreground">{plan.message}</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
      <span role="status">
        <Badge variant="secondary" className={cn("h-7 rounded-full px-2.5", PLAN_TONE[plan.status])}>
          {plan.status === "reading" && <Spinner className="size-3" />}
          {t.status[plan.status]}
        </Badge>
      </span>
      <div className="flex flex-wrap items-center gap-1">
        {plan.status === "ready" ? (
          <Button variant="secondary" className="h-10 rounded-full px-4" render={<Link href={planHref(plan)} />} nativeButton={false}>
            {t.openView}
          </Button>
        ) : plan.status !== "reading" ? (
          <Button
            variant={plan.status === "failed" ? "outline" : "secondary"}
            className="h-10 rounded-full px-4"
            render={<Link href={`/check${query}`} />}
            nativeButton={false}
          >
            {plan.status === "failed" ? t.seeWhy : t.checkPlan}
          </Button>
        ) : null}
        {plan.canEdit && onRemoved && (
          <Button
            variant="ghost"
            size="icon"
            className="size-control rounded-full"
            aria-label={`${t.removeFromProject}: ${plan.name}`}
            title={t.removeFromProject}
            disabled={removing}
            onClick={remove}
          >
            {removing ? <Spinner /> : <FolderMinus />}
          </Button>
        )}
        {plan.canEdit && (
          <Button
            variant="ghost"
            size="icon"
            className="size-control rounded-full text-muted-foreground hover:text-destructive"
            aria-label={`${t.delete}: ${plan.name}`}
            title={t.delete}
            onClick={() => setDeleting(true)}
          >
            <Trash2 />
          </Button>
        )}
      </div>
      <DeleteDialog
        title={t.deletePlanTitle(plan.name)}
        text={t.deletePlanText}
        open={deleting}
        onOpenChange={setDeleting}
        onDelete={async () => {
          await deletePlan(plan.id);
          notify.success(t.planDeleted);
          onDeleted();
        }}
      />
    </li>
  );
}
