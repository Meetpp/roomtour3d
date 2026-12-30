import type { PlanSummary } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { en } from "@/i18n/en";
import { PLAN_TONE } from "./plan-row";

const t = en.projects;
const ORDER: PlanSummary["status"][] = ["reading", "check", "ready", "failed"];

/** How many plans a project has, and how many are in each state. */
export function PlanStates({ plans }: { plans: PlanSummary[] }) {
  if (!plans.length) return <p className="text-sm text-muted-foreground">{t.noPlansYet}</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-muted-foreground">{t.planCount(plans.length)}</span>
      {ORDER.map((status) => {
        const count = plans.filter((plan) => plan.status === status).length;
        return count > 0 ? (
          <Badge key={status} variant="secondary" className={PLAN_TONE[status]}>
            {status === "reading" && <Spinner aria-hidden className="size-3" />}
            {count} {status === "reading" ? t.readingShort : t.status[status]}
          </Badge>
        ) : null;
      })}
    </div>
  );
}
