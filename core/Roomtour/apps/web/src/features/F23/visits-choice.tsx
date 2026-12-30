"use client";

import { Button } from "@/components/ui/button";
import { setConsent } from "@/features/F13/tracking";
import { useConsent } from "@/features/F13/visit-tracker";
import { en } from "@/i18n/en";
import { useSaveVisitsAnswer } from "./visits-answer";

const t = en.policy.visits;

/** At the end of the policy: a visitor changes their answer about the count of visits at any time. */
export function VisitsChoice() {
  const answer = useConsent();
  useSaveVisitsAnswer();
  const isOn = answer === "yes";
  return (
    <section aria-labelledby="visits-choice" className="panel space-y-3 p-5">
      <h2 id="visits-choice" className="text-xl">{t.title}</h2>
      <p role="status" className="text-sm">{t[answer ?? "open"]}</p>
      <Button variant="outline" className="h-10 rounded-full px-4" onClick={() => setConsent(isOn ? "no" : "yes")}>
        {isOn ? t.stop : t.start}
      </Button>
      <p className="text-sm text-muted-foreground">{t.where}</p>
    </section>
  );
}
