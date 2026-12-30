"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getPlanPage, type PlanSummary } from "@/api";

/** The largest page that the API gives (MAX_SIZE in apps/api/app/pagination.py). */
const PAGE_SIZE = 100;
const READING_AGAIN_MS = 3000;

export async function allPlans(): Promise<PlanSummary[]> {
  // By id: a plan that is added while we read moves the others to the next page.
  const plans = new Map<string, PlanSummary>();
  for (let page = 1; ; page++) {
    const { items } = await getPlanPage({ page, size: PAGE_SIZE });
    for (const plan of items) plans.set(plan.id, plan);
    if (items.length < PAGE_SIZE) return [...plans.values()];
  }
}

/**
 * The plans of the projects on the screen, by project id. The list of projects has no plans,
 * so they come from the list of plans. `enabled` is false for a role that may not read plans.
 * While a plan of these projects is being read, it asks again until the reading is done.
 */
export function useProjectPlans(projectIds: string[], enabled: boolean) {
  const [plans, setPlans] = useState<PlanSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);

  const load = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    allPlans()
      .then((all) => {
        setPlans(all);
        setFailed(false);
      })
      // With no answer at all, the cards show no states. If only a refresh fails, the last
      // states stay and the next refresh tries again.
      .catch(() => setFailed(true))
      .finally(() => {
        busy.current = false;
      });
  }, []);

  useEffect(() => {
    if (!enabled) return;
    load();
    // The same as useLoad in features/F19/parts.tsx: the next person never sees this data.
    return () => setPlans(null);
  }, [enabled, load]);

  const reading = !!plans?.some(
    (plan) => plan.status === "reading" && !!plan.projectId && projectIds.includes(plan.projectId)
  );
  useEffect(() => {
    if (!enabled || !reading) return;
    const timer = window.setInterval(load, READING_AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [enabled, reading, load]);

  return {
    loading: enabled && !plans && !failed,
    /** Null: not known. The card then shows no states. */
    plansOf: (id: string) => plans?.filter((plan) => plan.projectId === id) ?? null,
  };
}
