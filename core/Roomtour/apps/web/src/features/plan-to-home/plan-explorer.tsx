"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PencilRuler } from "lucide-react";
import type { PlanHome, PlanScope } from "@/api";
import { Button } from "@/components/ui/button";
import { en } from "@/i18n/en";
import { HomeLoading } from "@/features/F4-F8/home-screen";
import type { PlanBuilding } from "./outside";
import type { Site } from "./parts/map/property-map";
import type { Home } from "./sample";
import { toExplorerHome } from "./to-explorer";

// The same viewer as the sample homes on /homes. Three.js and the date of today exist only in the browser.
const Explorer = dynamic(() => import("@/features/F4-F8/explorer").then((m) => m.Explorer), {
  ssr: false,
  loading: HomeLoading,
});

const START = { view: "checks", walk: "walk", outside: "outside" } as const;

type Props = {
  id: string;
  name: string;
  home: PlanHome;
  site: Site;
  /** The page that the person opened. */
  start: keyof typeof START;
  scope: PlanScope;
  /** One floor of the building, for the view from outside. */
  block: Home;
  shift?: [number, number];
};

/** The 3D view of an uploaded plan: walk, outside, sun, airflow, design and save, as on /homes. */
export function PlanExplorer({ id, name, home, site, start, scope, block, shift }: Props) {
  const explorerHome = useMemo(() => toExplorerHome({ id, name }, home), [id, name, home]);
  const balconies = useMemo(() => home.rooms.filter((room) => room.type === "balcony").map((room) => room.id), [home]);
  const building: PlanBuilding = { home: block, balconies, shift, scope, floors: home.floors, unitFloor: home.unitFloor, site };
  // "Images and clips" (F10) opens a home on that section.
  const images = useSearchParams().get("show") === "images";
  const [section, setSection] = useState<string>(images ? "images" : START[start]);
  // The other sections are for looking, so only "Plan" has the button that changes the rooms.
  const planTab = section === "plan";
  const plan = `?plan=${encodeURIComponent(id)}`;

  return (
    <Explorer
      key={id} home={explorerHome} sample={false} planId={id} pagePath={`/view${plan}`} building={building} startAt={images ? "images" : START[start]}
      // The address follows the section, so a reload or a shared address opens the same one.
      onSection={(section) => {
        setSection(section);
        const url = new URL(location.href);
        url.pathname = section === "walk" || section === "outside" ? `/${section}` : "/view";
        if (section !== "images") url.searchParams.delete("show");
        history.replaceState(history.state, "", url);
      }}
      actions={
        planTab && (
          <>
            <Button variant="secondary" className="h-10 rounded-full" render={<Link href={`/check${plan}`} />} nativeButton={false}>
              <PencilRuler className="size-4" />
              {en.planViews.correct}
            </Button>
            <p className="w-full text-sm text-muted-foreground">{en.planViews.correctHelp}</p>
          </>
        )
      }
    />
  );
}
