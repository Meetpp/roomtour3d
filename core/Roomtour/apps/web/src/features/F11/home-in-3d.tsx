"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import { getMyCopy, keepMyCopy, wasSignedIn } from "@/api";
import { toast } from "@/components/ui/toast";
import { findHome, type Home } from "@/features/F4-F8/home";
import { HomeLoading } from "@/features/F4-F8/home-screen";
import type { HomeDesign } from "@/features/F4-F8/plan-design";
import { firstState, type HomeState } from "@/features/F4-F8/state";
import { en } from "@/i18n/en";
import { t as say } from "@/messages";
import { Notices } from "./notices";
import { keepChanges, otherCopy, ownCopy, putOwnCopy, readChanges, sameHome, withDesign, type OwnCopy } from "./own-changes";
import { useSignInFirst } from "./sign-in-first";

const t = en.shared;

// The 3D view, the date of today and the saved copy exist only in the browser.
const Explorer = dynamic(() => import("@/features/F4-F8/explorer").then((m) => m.Explorer), {
  ssr: false,
  loading: HomeLoading,
});

/** Behind a link until the project has a finished plan, and behind a wrong link if the visitor asks for it. */
export const SAMPLE_HOME = findHome("flat-london")!;

/** The place of the 3D view on our page. The view brings its own space at the sides, and its panel is on the left. */
const PLACE = "-mx-4 flex flex-col lg:h-[72dvh] lg:min-h-128 lg:*:flex-row-reverse!";

export const LoadingIn3d = () => (
  <div className={PLACE}>
    <HomeLoading />
  </div>
);

/** After a change, wait for this time before the device keeps it. A drag of a sofa makes many changes. */
const KEEP_MS = 300;

/** What the 3D view of this home shows: the copy in the address, and if there are changes that nobody saved. */
export type Shown = { homeId: string; copy: string | null; unsaved: boolean };

type Props = {
  home: Home;
  /** The furniture and the colours that the business saved. */
  design?: HomeDesign | null;
  sample: boolean;
  /** For the link of a saved copy. */
  pagePath?: string;
  /** With this box, the page takes a picture of the view. */
  place?: RefObject<HTMLDivElement | null>;
  /** Each time that the furniture or the colours change. */
  onState?: (state: HomeState) => void;
  /** What the visitor must know about this home. */
  notes?: string[];
  onShown?: (shown: Shown) => void;
  /** The page has its own window for pictures, so the button of the 3D view opens that one. */
  onPictures?: () => void;
};

/** The 3D view of F4 to F8 as a part of our page. A visitor looks without an account, and signs in to save. */
export function HomeIn3d(props: Props) {
  // With the key, each home starts with its own changes.
  return <OneHome key={props.home.id} {...props} />;
}

/** What this device kept of the home. `own`: the visitor sees more than the original from the start. */
function openHome(home: Home, start: HomeState) {
  const other = otherCopy(home.id, window.location.search);
  const kept = readChanges(home, other, start);
  return { kept, own: kept !== null || (!other && ownCopy(home.id) !== null) };
}

/** After "Save my copy": the account keeps the copy too, so each device of the person finds it. */
async function keepInAccount(homeId: string, copy: OwnCopy) {
  try {
    await keepMyCopy(homeId, copy);
    toast.add({ type: "success", title: t.kept, description: t.keptText });
  } catch {
    toast.add({
      type: "error",
      title: t.notKept,
      description: t.notKeptText,
      actionProps: { children: t.keepAgain, onClick: () => void keepInAccount(homeId, copy) },
    });
  }
}

function OneHome({ home, design = null, sample, pagePath, place, notes = [], onState, onShown, onPictures }: Props) {
  const start = useMemo(() => withDesign(home, firstState(home), design), [home, design]);
  // Null: we wait for the account, because it can have a copy from a different device.
  const [opened, setOpened] = useState(() => (wasSignedIn() ? null : openHome(home, start)));
  const [isOriginal, setIsOriginal] = useState(false);
  /** False while a saved copy loads: the view shows the original for a moment, and the note must not go away then. */
  const wasDifferent = useRef(false);

  useEffect(() => {
    if (opened) return;
    let here = true;
    getMyCopy(home.id)
      .then(({ saved }) => saved && putOwnCopy(home.id, saved))
      // Without an answer, the visitor still has the copy of this device.
      .catch(() => {})
      .then(() => here && setOpened(openHome(home, start)));
    return () => {
      here = false;
    };
  }, [opened, home, start]);

  const change = useRef<{ other: string | null; copy: string | null; state: HomeState; saved: HomeState } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const keep = useCallback(() => {
    clearTimeout(timer.current);
    if (!change.current) return;
    const { other, copy, state, saved } = change.current;
    change.current = null;
    const unsaved = !sameHome(state, saved);
    keepChanges(home.id, other, unsaved ? state : null);
    const original = sameHome(state, start);
    wasDifferent.current ||= !original;
    setIsOriginal(original && wasDifferent.current);
    onShown?.({ homeId: home.id, copy, unsaved });
  }, [home.id, start, onShown]);

  const onChange = useCallback((state: HomeState, saved: HomeState) => {
    onState?.(state);
    // Read the address now: after a choice of a different home, it is the address of that one.
    const { search } = window.location;
    change.current = { other: otherCopy(home.id, search), copy: new URLSearchParams(search).get("copy"), state, saved };
    clearTimeout(timer.current);
    timer.current = setTimeout(keep, KEEP_MS);
  }, [home.id, onState, keep]);

  // A refresh, or the choice of a different home, can come before the time is over.
  useEffect(() => {
    window.addEventListener("pagehide", keep);
    return () => {
      window.removeEventListener("pagehide", keep);
      keep();
    };
  }, [keep]);

  const own = useRef<HTMLDivElement>(null);
  const box = place ?? own;
  const { signedIn, askToSignIn, signInDialog } = useSignInFirst();
  const insideCount = useRef<HTMLSpanElement>(null);
  const saving = useRef<"no" | "asking" | "yes">("no");

  /** The 3D view knows nothing about our page, so we see each click on its buttons first. */
  async function beforeClick(event: MouseEvent) {
    const button = (event.target as Element).closest("button");
    if (button?.textContent === say("view.inside")) insideCount.current?.click();
    if (onPictures && button?.getAttribute("aria-label") === say("view.saveImage")) {
      event.stopPropagation();
      return onPictures();
    }

    const texts = [say("save.button"), say("save.again"), en.clips.open];
    if (!button || !texts.includes(button.textContent) || saving.current === "yes") return;
    event.stopPropagation();
    if (saving.current === "asking") return;
    saving.current = "asking";
    // When the server cannot say who this is, nothing is saved before a sign-in.
    const isSignedIn = await signedIn().catch(askToSignIn);
    saving.current = "yes";
    if (isSignedIn) button.click();
    saving.current = "no";
  }

  return (
    <>
      <Notices notes={opened?.own && !isOriginal ? [t.ownChanges, ...notes] : notes} />
      <div ref={box} className={PLACE} onClickCapture={beforeClick}>
        {opened ? (
          <Explorer
            home={home}
            sample={sample}
            pagePath={pagePath}
            start={start}
            kept={opened.kept}
            onState={onChange}
            asksSignIn
            onSaved={(copy) => void keepInAccount(home.id, copy)}
          />
        ) : (
          <HomeLoading />
        )}
        {/* F13 counts a click on an element with this name. This one stands for the button "Stand inside". */}
        <span ref={insideCount} hidden data-track-action="walk_inside" />
        {signInDialog}
      </div>
    </>
  );
}
