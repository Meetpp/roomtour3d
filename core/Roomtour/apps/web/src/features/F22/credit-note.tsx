"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Coins, TriangleAlert } from "lucide-react";
import { getCreditCost, type CreditAction, type CreditCost } from "@/api";
import { t } from "@/messages";
import { creditsText } from "./edit-values";

/**
 * Says what an action costs, next to its button. Nothing when it is free, or already paid for this plan or lead.
 * `reference` is the ID of that plan or lead. `times`: how many of them one click starts.
 */
export function CreditNote({ action, reference, times = 1 }: { action: CreditAction; reference?: string; times?: number }) {
  const [answer, setAnswer] = useState<CreditCost | null>(null);

  useEffect(() => {
    let here = true;
    getCreditCost(action, reference).then(
      (now) => here && setAnswer(now),
      // The note is a help. The action itself says it when there are not enough credits.
      (cause) => console.error("We could not read the credits.", cause),
    );
    return () => {
      here = false;
    };
  }, [action, reference]);

  if (!answer?.cost) return null;
  const cost = answer.cost * times;
  const enough = answer.left >= cost;
  const words = { action: t(`credits.action.${action}`), cost: creditsText(cost), left: answer.left.toLocaleString("en-US") };
  return (
    <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
      {enough ? <Coins aria-hidden className="size-4 shrink-0" /> : <TriangleAlert aria-hidden className="size-4 shrink-0 text-warning" />}
      <span className="min-w-0">
        {t(answer.can_buy ? "credits.note" : "credits.note.business", words)}{" "}
        {!enough && !answer.can_buy && t("credits.ask")}
        {!enough && answer.can_buy && (
          <Link href="/billing" className="rounded-sm text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {t("credits.buy")}
          </Link>
        )}
      </span>
    </p>
  );
}
