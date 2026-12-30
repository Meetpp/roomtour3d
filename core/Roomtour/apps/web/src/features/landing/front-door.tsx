"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode } from "react";
import { knownMe } from "@/api";
import { Waiting } from "@/features/auth/parts";
import { askMe } from "@/features/auth/session";
import { screenText } from "@/i18n/screen-text";
import { PLANS_TITLE } from "@/lib/seo";
import { LandingLoading } from "./landing-loading";

const Building = () => (
  <div className="brand-page fixed inset-0">
    <LandingLoading />
  </div>
);

// Loads only for a visitor, so the app stays light for a signed-in person.
const LandingScreen = dynamic(() => import("./landing-screen").then((m) => m.LandingScreen), { loading: Building });

/**
 * The address "/": a visitor sees the landing page, a signed-in person sees their own page.
 * A visitor also sees it when the API does not answer: the page needs no data.
 * It wraps every guarded page, and `here` is true only at "/". A wrapper that comes and goes makes
 * React build the menu and the top bar again, which looks like a reload of the page.
 * This only picks the screen. The guard inside `children` still checks the sign-in.
 */
export function FrontDoor({ here, children }: { here: boolean; children: ReactNode }) {
  const [who, setWho] = useState<"asking" | "visitor" | "member">(() => (knownMe() ? "member" : "asking"));

  useEffect(() => {
    if (!here || who !== "asking") return;
    let open = true;
    askMe().then(
      () => open && setWho("member"),
      () => open && setWho("visitor"),
    );
    return () => {
      open = false;
    };
  }, [here, who]);

  useEffect(() => {
    if (!here || who !== "member") return;
    // Next.js writes the title of the landing page after this effect, so this keeps watching it.
    // In the language of the person, or the translation of the page (screen-watcher.ts) writes it again.
    const name = () => {
      const title = screenText(PLANS_TITLE);
      if (document.title !== title) document.title = title;
    };
    name();
    const watch = new MutationObserver(name);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [here, who]);

  // A person that another page already knows never waits here.
  if (!here || who === "member" || knownMe()) return children;
  if (who === "visitor") return <LandingScreen />;
  // The same screen as the guard, because we do not know yet who it is.
  return (
    <div className="flex h-dvh flex-col bg-background">
      <Waiting error="" retry={() => setWho("asking")} />
    </div>
  );
}
