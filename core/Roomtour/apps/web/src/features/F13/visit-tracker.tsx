"use client";

import { useEffect, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { ApiError, sendEvents, type Feature, type ShareAction } from "@/api";
import { en } from "@/i18n/en";
import { t } from "@/messages";
import { Button } from "@/components/ui/button";
import { readConsent, setConsent, sharedFrom, subscribe, visitOf, type Place } from "./tracking";

const SEND_EVERY_MS = 4000;
const GROUP = 50; // The API accepts no more in one request.

type Click = { feature: Feature } | { room: string } | { action: ShareAction } | { plan: string };

/** Starts to count one home. Call it only after the visitor agrees. */
function startVisit(place: Place) {
  const visit = visitOf(sharedFrom(place));
  let waiting: Click[] = shownPlan ? [{ plan: shownPlan }] : [];
  let visitSent = false;

  function flush() {
    if (visitSent && waiting.length === 0) return;
    const group = waiting.slice(0, GROUP);
    waiting = waiting.slice(GROUP);
    visitSent = true;
    sendEvents(
      visit,
      group.flatMap((click) => ("feature" in click ? click.feature : [])),
      group.flatMap((click) => ("room" in click ? click.room : [])),
      group.flatMap((click) => ("action" in click ? click.action : [])),
      group.flatMap((click) => ("plan" in click ? click.plan : [])),
    ).catch((cause) => {
      // The API refused this group, so it would refuse it each time.
      if (cause instanceof ApiError && cause.status === 400) return;
      // Counting must never disturb the visitor. Try again with the next group.
      waiting = [...group, ...waiting];
      visitSent = false;
    });
  }

  flush();
  const timer = setInterval(flush, SEND_EVERY_MS);
  // "pagehide" also runs on a phone, where "beforeunload" often does not.
  window.addEventListener("pagehide", flush);
  // WhatsApp opens in front of the page, and a phone can then stop the page without "pagehide".
  const flushIfHidden = () => document.hidden && flush();
  document.addEventListener("visibilitychange", flushIfHidden);
  return {
    count: (click: Click) => void waiting.push(click),
    stop() {
      clearInterval(timer);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flushIfHidden);
      flush();
    },
  };
}

// The visit on the screen now. Null before the visitor agrees, and on a page that counts nothing.
let current: ReturnType<typeof startVisit> | null = null;

/** Counts a tap on a room of the 3D view, which has no element to put `data-track` on. */
export const trackRoom = (name: string) => current?.count({ room: name });

// The unit on the screen. The visitor can agree after it opened, so a new visit starts with it.
let shownPlan: string | null = null;

/** Tells which plan of a share link is open. Null: none, for example a sample home. */
export function trackPlan(id: string | null) {
  shownPlan = id;
  if (id) current?.count({ plan: id });
}

/** Counts the clicks on every element inside it that has `data-track="<feature>"` or `data-track-action="<action>"`. */
export function VisitTracker({ children, ...place }: Place & { children: ReactNode }) {
  const consent = useSyncExternalStore(subscribe, readConsent, () => null);
  const link = "link" in place ? place.link : null;
  const homeId = "link" in place ? "" : place.homeId;

  useEffect(() => {
    if (consent !== "yes") return;
    const started = startVisit(link ? { link } : { homeId });
    current = started;
    return () => {
      current = null;
      started.stop();
    };
  }, [consent, link, homeId]);

  function count(event: MouseEvent) {
    const { track, trackAction } =
      (event.target as Element).closest<HTMLElement>("[data-track], [data-track-action]")?.dataset ?? {};
    if (track) current?.count({ feature: track as Feature });
    if (trackAction) current?.count({ action: trackAction as ShareAction });
  }

  return <div className="contents" onClickCapture={count}>{children}</div>;
}

// "no" on the server, so the notice does not flash for a person who already answered.
export const useConsent = () => useSyncExternalStore(subscribe, readConsent, () => "no" as const);

/** A small notice, until the visitor answers. Nothing is saved or sent before the answer. */
export function ConsentNotice() {
  if (useConsent()) return null;
  return (
    <section aria-label={t("consent.title")} className="space-y-3 px-4 py-3 sm:border-t sm:border-border sm:p-5">
      <p className="text-sm text-muted-foreground">
        {t("consent.text")}{" "}
        {/* A new tab, so the home and the question stay open. */}
        <a
          href="/privacy"
          target="_blank"
          rel="noreferrer"
          className="rounded-sm text-accent underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {en.policy.pageTitle}
        </a>
      </p>
      {/* The two answers look the same, so the choice is fair. */}
      <div className="flex gap-2">
        <Button variant="outline" className="h-control flex-1 rounded-full" onClick={() => setConsent("no")}>{t("consent.no")}</Button>
        <Button variant="outline" className="h-control flex-1 rounded-full" onClick={() => setConsent("yes")}>{t("consent.yes")}</Button>
      </div>
    </section>
  );
}
