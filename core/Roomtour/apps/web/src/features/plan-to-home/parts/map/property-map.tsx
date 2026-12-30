"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { findAddress, MAPBOX_TOKEN, type MapPlace, type PlanHome } from "@/api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { addressAt, isAt, pointOf, type Point } from "../../plan-on-map";
import type { Home } from "../../sample";
import { CanvasSkeleton } from "../three/canvas-frame";
import type { SunPoint } from "../three/building";
import type { Shape } from "./building-layer";
import { PlaceSearch } from "./place-search";
import type { MapHandle } from "./satellite-map";

const SatelliteMap = dynamic(() => import("./satellite-map"), {
  ssr: false,
  loading: () => <CanvasSkeleton label="Opening the satellite map" />,
});

/** Where the building stands. The four plan screens share it. */
export type Site = {
  address: PlanHome["address"];
  northDeg: number | null;
  saving: boolean;
  error: string | null;
  /** Null: this person can look, but not move the building. */
  save: ((values: Partial<Pick<PlanHome, "address" | "northDeg" | "floors" | "unitFloor">>) => void) | null;
};

const NAME_WAIT_MS = 4000;

/**
 * The name to save for a place that the person searched. The terms of Mapbox do not let us keep its
 * answer, so we keep the words of the person. Our own address search can complete them: "dubai mar"
 * becomes "Dubai Marina, Dubai".
 */
async function nameOf(place: MapPlace, words: string): Promise<string> {
  const late = new Promise<string>((done) => setTimeout(() => done(words), NAME_WAIT_MS));
  const found = findAddress(words).then(
    ({ data }) => data.find((one) => one.name.toLowerCase().startsWith(words.toLowerCase()) && isAt({ ...place, box: null }, one))?.name.slice(0, 400) ?? words,
    () => words,
  );
  return Promise.race([found, late]);
}

/** The state that a map and its controls share. They can stand in two parts of a screen. */
export function usePlacing(site: Site) {
  const { address, northDeg, save } = site;
  const map = useRef<MapHandle>(null);
  const [far, setFar] = useState(false);
  // The turn of the slider, until the saved home has a new north. So it does not jump back during the save.
  const [turning, setTurning] = useState<number | null>(null);
  const [saved, setSaved] = useState(northDeg);
  const sought = useRef<{ place: MapPlace; name: Promise<string> } | null>(null);
  const moves = useRef(0);
  if (saved !== northDeg) {
    setSaved(northDeg);
    setTurning(null);
  }
  return {
    site, map, far, setTurning,
    point: pointOf(address),
    turn: turning ?? Math.round(northDeg ?? 0) % 360,
    turnText: northDeg === null && turning === null ? "North is not set" : null,
    find: (place: MapPlace, words: string) => {
      setFar(false);
      sought.current = { place, name: nameOf(place, words) };
      map.current?.goTo(place);
    },
    put: () => setFar(map.current?.putHere() === false),
    move: async (at: Point) => {
      const mine = ++moves.current;
      const last = sought.current;
      const name = last && isAt(last.place, at) ? await last.name : null;
      // The person moved the building again during the search of the name.
      if (mine === moves.current) save?.({ address: addressAt(address, at, name) });
    },
  };
}
export type Placing = ReturnType<typeof usePlacing>;

/** The satellite map with the building on it. It fills its parent. */
export function PlaceMap({ placing, home, shape, sun, spin }: {
  placing: Placing; home: Home; shape: Shape; sun?: SunPoint; spin?: boolean;
}) {
  const { map, point, turn, site, move } = placing;
  if (!MAPBOX_TOKEN) return <NoKey />;
  return (
    <SatelliteMap
      ref={map} home={home} shape={shape} point={point} northDeg={turn} disabled={!site.save}
      sun={sun} spin={spin} onPoint={move}
    />
  );
}

const NoKey = () => (
  <Alert variant="destructive">
    <AlertDescription>The satellite map needs a key. Add NEXT_PUBLIC_MAPBOX_TOKEN to the .env file and start the app again.</AlertDescription>
  </Alert>
);

/** Put the building on its plot, and turn it. `narrow` is for a side panel. */
export function PlaceControls({ placing, narrow = false }: { placing: Placing; narrow?: boolean }) {
  const { site, point, turn, turnText, far, setTurning, put } = placing;
  const { save } = site;
  return (
    <>
      {site.error && (
        <Alert variant="destructive">
          <AlertDescription>We did not save the place. {site.error}</AlertDescription>
        </Alert>
      )}
      {save ? (
        <div className={cn("grid grid-cols-1 items-end gap-3", !narrow && "md:grid-cols-[auto_1fr]")}>
          <Button variant="secondary" className="h-10 rounded-full" onClick={put}>
            <MapPin className="size-4" />
            {point ? "Move the building here" : "Put the building here"}
          </Button>
          {point && (
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <Label id="plan-turn" className="text-sm">Turn the building</Label>
                <span className="text-sm text-muted-foreground">
                  {turnText ?? `The top of the plan points to ${turn}°`}
                </span>
              </div>
              <Slider
                aria-labelledby="plan-turn" className="py-3" min={0} max={359} step={1} value={[turn]}
                onValueChange={(value) => setTurning(Array.isArray(value) ? value[0] : value)}
                onValueCommitted={(value) => save({ northDeg: Array.isArray(value) ? value[0] : value })}
              />
            </div>
          )}
          <p role="status" className={cn("text-sm text-muted-foreground", !narrow && "md:col-span-2")}>
            {site.saving ? "Saving the place."
              : far ? "Zoom in until you see the plot. Then put the building."
              : point ? "Drag the pin to move the building. 0° is north and 90° is east. The sun, the airflow and Vastu use this direction."
              : "Search a place, zoom in, and click the plot. The building then stands there."}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {point ? "Only the person who added this plan can move the building." : "This plan has no place on the map yet. The person who added it can set one."}
        </p>
      )}
    </>
  );
}

type Props = {
  home: Home; shape: Shape; site: Site; className?: string;
  /** False: the screen below has the address search. */
  search?: boolean;
};

/** Find any place in the world, put the building there, and turn it to match the plot. */
export function PropertyMap({ home, shape, site, className, search = true }: Props) {
  const placing = usePlacing(site);
  if (!MAPBOX_TOKEN) return <NoKey />;
  return (
    <div className={cn("flex min-h-0 flex-col gap-3", className)}>
      {search && <PlaceSearch onFound={placing.find} />}
      <div className="relative min-h-80 w-full flex-1 overflow-hidden rounded-2xl border border-border">
        <PlaceMap placing={placing} home={home} shape={shape} />
      </div>
      <PlaceControls placing={placing} />
    </div>
  );
}
