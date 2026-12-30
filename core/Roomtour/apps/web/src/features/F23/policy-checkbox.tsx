"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ApiError, getPolicy, type Policy } from "@/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { en } from "@/i18n/en";
import { PolicyBody, PolicyVersionLine } from "./policy-body";
import { linkIn } from "./policy-text";

const t = en.policy;
const LINK =
  "cursor-pointer rounded-full font-medium text-accent underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The checkbox of a new account. Put it in a `Form`: the data then has `policy_version`, the number
 * that the person accepts. Give `onBlocked` to the `blocked` of the `Form`, so the button waits for the tick. The box starts empty, and the
 * link opens the policy over the form, so the person loses nothing that they typed.
 */
export function PolicyCheckbox({ kind, onBlocked }: {
  /** The same as `kind` of the `Form`: when it changes, an old error goes away. The tick stays. */
  kind?: string;
  /** True while there is a policy to accept and no tick. */
  onBlocked: (blocked: boolean) => void;
}) {
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed" | "none">("loading");
  const [ticked, setTicked] = useState(false);
  const [problem, setProblem] = useState("");
  const [reading, setReading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef({ policy, ticked });
  useEffect(() => {
    latest.current = { policy, ticked };
  });

  const blocked = state !== "none" && !ticked;
  useEffect(() => onBlocked(blocked), [blocked, onBlocked]);

  const [lastKind, setLastKind] = useState(kind);
  if (kind !== lastKind) {
    setLastKind(kind);
    setProblem("");
  }

  useEffect(() => {
    let here = true;
    function load() {
      getPolicy().then(
        (now) => {
          if (!here) return;
          const before = latest.current.policy;
          setPolicy(now);
          setState("ready");
          if (before && before.number !== now.number) {
            // With a tick, the form went out, and the refusal of the server already says it.
            if (!latest.current.ticked) setProblem(t.isNew);
            setTicked(false);
          }
        },
        (cause) => {
          if (!here || latest.current.policy) return;
          // With no policy on the server there is nothing to accept, and the server asks for nothing.
          setState(cause instanceof ApiError && cause.status === 404 ? "none" : "failed");
        },
      );
    }
    load();

    const form = row.current?.closest("form");
    function onSubmit() {
      // In a form with steps, the box is off until its step is open.
      if (row.current?.closest("fieldset:disabled")) return;
      if (!latest.current.ticked) setProblem(t.accept);
      // The admin can publish while a person fills in the form. The server then refuses the old
      // version, and this already shows the new one.
      load();
    }
    form?.addEventListener("submit", onSubmit);
    return () => {
      here = false;
      form?.removeEventListener("submit", onSubmit);
    };
  }, [attempt]);

  const words = policy && (linkIn(policy.sentence) ?? { before: `${policy.sentence} `, link: t.pageTitle, after: "" });

  return (
    <div ref={row} className="space-y-2" hidden={state === "none"}>
      {state === "loading" && <Skeleton className="h-10 rounded-lg" />}
      {state === "failed" && (
        <div className="flex flex-wrap items-center gap-2">
          <FieldError>{t.failed}</FieldError>
          <Button
            type="button"
            variant="outline"
            className="h-10 rounded-full px-4"
            onClick={() => {
              setState("loading");
              setAttempt((count) => count + 1);
            }}
          >
            {en.auth.retry}
          </Button>
        </div>
      )}
      {policy && words && (
        <>
          <Label htmlFor={id} className="min-h-10 cursor-pointer items-start gap-3 py-1 leading-normal font-normal">
            <Checkbox
              id={id}
              name="policy_version"
              value={policy.number}
              required
              checked={ticked}
              onCheckedChange={(checked) => {
                setTicked(checked);
                setProblem("");
              }}
              aria-invalid={!!problem}
              aria-describedby={problem ? `${id}-problem` : undefined}
              className="mt-0.5"
            />
            <span className="min-w-0">
              {words.before}
              <button type="button" className={LINK} onClick={() => setReading(true)}>{words.link}</button>
              {words.after}
            </span>
          </Label>
          {problem && <FieldError id={`${id}-problem`}>{problem}</FieldError>}
          <Dialog open={reading} onOpenChange={setReading}>
            <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 rounded-2xl p-6 sm:max-w-xl">
              <DialogHeader className="pr-8">
                <DialogTitle>{policy.title}</DialogTitle>
                <DialogDescription>{t.readIt}</DialogDescription>
              </DialogHeader>
              <div tabIndex={0} role="region" aria-label={policy.title} className="min-h-0 space-y-4 overflow-y-auto rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <PolicyVersionLine policy={policy} />
                <PolicyBody text={policy.text} className="text-sm" />
              </div>
              <Button variant="outline" className="h-10 rounded-full" onClick={() => setReading(false)}>
                {t.back}
              </Button>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
