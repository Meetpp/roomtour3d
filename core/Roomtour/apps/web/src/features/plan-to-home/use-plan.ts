"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, getPlan, type Plan } from "@/api";

const ASK_AGAIN_MS = 2000;

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

export type PlanError = { message: string; signIn: boolean };

export const planError = (error: unknown): PlanError => ({
  message: messageOf(error),
  signIn: error instanceof ApiError && error.status === 401,
});

/** One plan of the API. Asks again while the reading runs, and saves one change after the other. */
export function usePlan(id: string) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<PlanError | null>(null);
  const [saving, setSaving] = useState(0);
  const latest = useRef<Plan | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const show = useCallback((next: Plan) => {
    latest.current = next;
    setPlan(next);
    setError(null);
  }, []);

  const load = useCallback(
    () => getPlan(id).then(show, (cause) => setError(planError(cause))),
    [id, show]
  );

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (plan?.status !== "reading") return;
    // After an error too: a short loss of the network must not stop the waiting.
    const timer = window.setInterval(load, ASK_AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [plan?.status, load]);

  /** Each change starts from the last saved plan, so two quick changes do not overwrite each other. */
  const change = useCallback(
    (ask: (plan: Plan) => Promise<Plan>): Promise<Plan | null> => {
      setSaving((count) => count + 1);
      const result = queue.current.then(async () => {
        try {
          if (!latest.current) return null;
          const next = await ask(latest.current);
          show(next);
          return next;
        } catch (cause) {
          setError(planError(cause));
          return null;
        } finally {
          setSaving((count) => count - 1);
        }
      });
      queue.current = result;
      return result;
    },
    [show]
  );

  return { plan, error, saving: saving > 0, load, change };
}
