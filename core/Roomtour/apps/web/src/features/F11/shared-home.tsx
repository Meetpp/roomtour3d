"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Images } from "lucide-react";
import type { SharedHome } from "@/api";
import { Choice } from "@/components/choice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ErrorText } from "@/features/auth/parts";
import { AccessNote } from "@/features/F19/access-note";
import { Page, SampleBadge } from "@/features/F19/parts";
import { buildingOf } from "@/features/F12/building";
import { CompareLink, CompareSample, CompareSection } from "@/features/F12/compare-builder";
import { canCompare } from "@/features/F12/facts";
import { trackPlan } from "@/features/F13/visit-tracker";
import type { HomeState } from "@/features/F4-F8/state";
import { PLACE_UNTIL_SET, toExplorerHome } from "@/features/plan-to-home/to-explorer";
import { en } from "@/i18n/en";
import { HomeIn3d, SAMPLE_HOME, type Shown } from "./home-in-3d";
import { LinkButtons, pill, PillText } from "./link-buttons";
import { Notices } from "./notices";
import { addressOf } from "./own-changes";
import { preparePictures } from "./files";
import { PicturesDialog } from "./pictures-dialog";
import { useSignInFirst } from "./sign-in-first";

const t = en.shared;

/** The page behind a share link: each finished plan of the project, or the sample home until there is one. */
export function SharedHomeView({ link, shared, onSignIn }: { link: string; shared: SharedHome; onSignIn: () => void }) {
  const { name: project, referral_code: code, plans, for_team: forTeam } = shared;
  const pathname = usePathname();
  const search = useSearchParams();
  const asked = search.get("plan");
  const org = search.get("org");
  const plan = plans.find(({ id }) => id === asked) ?? plans.at(0);
  const home = useMemo(() => (plan ? toExplorerHome(plan, plan.home) : SAMPLE_HOME), [plan]);
  const building = useMemo(() => buildingOf(shared), [shared]);
  const many = plans.length > 1;
  const unit = plan && building.units[plans.indexOf(plan)].no;

  // Only after "Accept": F13 sends nothing before that.
  const planId = plan?.id ?? null;
  useEffect(() => {
    trackPlan(planId);
    return () => trackPlan(null);
  }, [planId]);

  const view = useRef<HTMLDivElement>(null);
  const pictures = useRef<HTMLButtonElement>(null);
  const seen = useRef<HomeState | null>(null);
  const see = useCallback((state: HomeState) => {
    seen.current = state;
  }, []);
  const [lastShown, setShown] = useState<Shown | null>(null);
  // For a moment after a choice, this is still the home from before.
  const shown = lastShown?.homeId === home.id ? lastShown : null;
  // The 3D home comes first. Then the parts for the pictures load.
  const drawn = lastShown !== null;
  useEffect(() => {
    if (drawn) preparePictures();
  }, [drawn]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const { signedIn, signInDialog } = useSignInFirst();
  const chooseId = useId();

  async function savePictures() {
    setError("");
    try {
      if (!(await signedIn())) return;
      onSignIn();
      setOpen(true);
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  const notes = plan
    ? [home.place === PLACE_UNTIL_SET && t.noPlace, plan.home.northDeg === null && t.noNorth].filter((note) => note !== false)
    : [t.sampleHere];

  const controls = (
    // On a phone the choice of the home has its own row. The three buttons with a short word are the next row.
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      {shared.is_sample && <SampleBadge />}
      {/* The 3D view has this label too, but on a wide screen the card of "I am interested" can lie on it. */}
      <Badge variant="secondary" className="max-lg:hidden">{t.estimate}</Badge>
      {many && (
        <div className="flex min-w-0 flex-1 items-center gap-2 max-sm:basis-full">
          <Label htmlFor={chooseId} className="shrink-0 text-muted-foreground max-sm:sr-only">{t.homes(plans.length)}</Label>
          <Choice
            id={chooseId}
            value={plan!.id}
            // The address of an own copy belongs to one plan, so it goes away here.
            onValue={(id) => window.history.replaceState(null, "", addressOf(pathname, id, null, org))}
            options={plans.map(({ id }, index) => ({ value: id, label: building.units[index].no }))}
            className="sm:w-52"
          />
        </div>
      )}
      {/* The main action of this page is "I am interested" (F20). */}
      <Button ref={pictures} variant="secondary" className={pill(true)} data-track-action="pictures" onClick={savePictures}>
        <Images />
        <PillText text={t.pictures} short={t.picturesShort} />
      </Button>
      <LinkButtons
        compact
        url={window.location.origin + addressOf(pathname, many ? plan!.id : null, shown?.copy ?? null, org)}
        project={project}
        note={shown?.unsaved && t.withoutChanges}
      />
    </div>
  );

  return (
    <Page title={project} titleAs="p" text={shared.address} action={controls}>
      <ErrorText text={error} />
      {forTeam && (
        <AccessNote
          access={forTeam.access}
          projectId={forTeam.project_id}
          canChange={forTeam.can_change}
          className="rounded-2xl bg-surface-2 px-4 text-sm"
        />
      )}
      <HomeIn3d
        home={home}
        design={plan?.design}
        sample={!plan}
        // The plan is in the address. So a copied link, and a saved copy, open the same home again.
        pagePath={addressOf(pathname, plan?.id ?? null, null, org)}
        place={view}
        notes={notes}
        onState={see}
        onShown={setShown}
        // A click on our button, because F13 counts that one.
        onPictures={() => pictures.current?.click()}
      />

      {signInDialog}
      <PicturesDialog
        open={open}
        onOpenChange={setOpen}
        home={home}
        project={many ? `${project}, ${unit}` : project}
        code={code}
        isSample={!plan || shared.is_sample}
        view={view}
        seen={seen}
      />

      {plan ? (
        <CompareLink link={link} />
      ) : canCompare(building) && (
        <CompareSection notice={<Notices notes={[en.compare.sampleUnits]} />}>
          <CompareSample building={building} />
        </CompareSection>
      )}

      <p className="text-sm text-muted-foreground">
        {[shared.organization_name && en.access.sharedBy(shared.organization_name), en.access.sharedEstimate].filter(Boolean).join(". ")}{" "}
        <Link
          href="/privacy"
          target="_blank"
          className="rounded-full text-accent underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {en.policy.pageTitle}
        </Link>
      </p>
    </Page>
  );
}
