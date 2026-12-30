"use client";

import { Fragment, Suspense, useEffect, useLayoutEffect, useSyncExternalStore, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { DirectionProvider } from "@base-ui/react/direction-provider";
import { loadSettings } from "@/features/architect-panel/settings";
import { directionOf, language, onLanguage, speak } from "./language";
import { watchScreen } from "./screen-watcher";
import "./rtl.css";

/**
 * Takes the language of the account on every page, and right after the sign-in: a second browser
 * does not know it yet. It asks the API one time for each page load, and nothing for a visitor.
 */
function AccountLanguage() {
  // It has its own <Suspense>, because the server does not know the address of every page.
  const path = usePathname();
  useEffect(() => loadSettings(), [path]);
  return null;
}

/**
 * Draws the app in the language of the person. The page of the server is in English, so React
 * takes that over first. A different language then draws everything again, before anybody sees it.
 */
export function LanguageGate({ children }: { children: ReactNode }) {
  const now = useSyncExternalStore(onLanguage, language, () => "en" as const);
  speak(now);

  // It starts after React took over the English page of the server, so React never finds a changed text.
  useLayoutEffect(() => (now === "en" ? undefined : watchScreen()), [now]);

  useLayoutEffect(() => {
    // The start script hides the page until here.
    if (now === language()) document.documentElement.style.visibility = "";
  }, [now]);

  return (
    <DirectionProvider direction={directionOf(now)}>
      <Suspense>
        <AccountLanguage />
      </Suspense>
      <Fragment key={now}>{children}</Fragment>
    </DirectionProvider>
  );
}
