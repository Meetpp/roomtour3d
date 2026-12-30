"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getPlanPage, type Page, type PageQuery, type PlanSummary } from "@/api";
import { planError, type PlanError } from "./use-plan";

const ASK_AGAIN_MS = 4000;

/**
 * One page of the plans of the signed-in person and their business (the page is in the address,
 * see useListParams). Asks again while a plan on this page is being read. When the page is past
 * the end, for example after the last plan of it was deleted, it calls `toPage` with the last page.
 */
export function usePlans(query: PageQuery, toPage: (page: number) => void) {
  const [page, setPage] = useState<Page<PlanSummary> | null>(null);
  const [error, setError] = useState<PlanError | null>(null);
  const plans = page?.items ?? null;
  const reading = plans?.some((plan) => plan.status === "reading") ?? false;
  const jump = useRef(toPage);
  useEffect(() => {
    jump.current = toPage;
  });
  const key = JSON.stringify(query);

  const load = useCallback(() => {
    const asked = JSON.parse(key) as PageQuery;
    return getPlanPage(asked).then(
      (answer) => {
        setError(null);
        const last = Math.max(1, Math.ceil(answer.total / answer.size));
        if (answer.items.length === 0 && asked.page > last) jump.current(last);
        else setPage(answer);
      },
      (cause) => setError(planError(cause))
    );
  }, [key]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!reading) return;
    const timer = window.setInterval(load, ASK_AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [reading, load]);

  return { plans, total: page?.total ?? 0, error, load };
}

/**
 * How many plans wait for the person: to check, or failed. For the count in the side menu.
 * Asks once for each page the person opens, and only when `enabled` (a role that sees "Plans to check").
 */
export function usePlansWaiting(enabled: boolean, pathname: string) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    // One row is enough: the server counts them all in X-Total-Count.
    getPlanPage({ page: 1, size: 1, status: ["check", "failed"] }).then(
      (answer) => {
        if (current) setCount(answer.total);
      },
      // The count is a hint. The page itself shows the error.
      () => {}
    );
    return () => {
      current = false;
    };
  }, [enabled, pathname]);

  return enabled ? count : 0;
}
