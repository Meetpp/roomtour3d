"use client";

import { useEffect } from "react";
import { getPolicy, saveVisitsAnswer } from "@/api";
import { readConsent, subscribe, visitorId } from "@/features/F13/tracking";

/** Saves each new answer to the count of visits, with the version of the policy that is online. */
export function useSaveVisitsAnswer() {
  useEffect(() => {
    let last = readConsent();
    return subscribe(() => {
      const answer = readConsent();
      if (answer === last) return;
      last = answer;
      if (!answer) return; // The person takes the answer back, and the page asks again.
      getPolicy()
        .then(({ number }) => saveVisitsAnswer(answer === "yes", number, visitorId()))
        .catch(() => {}); // It must never disturb the visitor.
    });
  }, []);
}
