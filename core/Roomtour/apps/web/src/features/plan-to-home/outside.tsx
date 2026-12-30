"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus } from "lucide-react";
import type { PlanScope } from "@/api";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { PAINTS } from "@/features/F4-F8/materials";
import { Note, Segments, TimeSlider } from "@/features/F4-F8/parts";
import { Swatches } from "@/features/F4-F8/pictures";
import { en } from "@/i18n/en";
import { t as word } from "@/messages";
import type { Shape } from "./parts/map/building-layer";
import { PlaceSearch } from "./parts/map/place-search";
import { PlaceControls, PlaceMap, usePlacing, type Site } from "./parts/map/property-map";
import { levelsOf, type SunPoint } from "./parts/three/building";
import type { Home } from "./sample";

const t = en.planOutside;

/** The building of an uploaded plan, for the section "Outside" of the viewer. */
export type PlanBuilding = {
  /** One floor of the building. */
  home: Home;
  /** The rooms of `home` that are balconies. */
  balconies: readonly string[];
  /** From the middle of the full plan to the middle of this floor, for the map. */
  shift?: [number, number];
  scope: PlanScope;
  floors: number | null;
  unitFloor: number | null;
  site: Site;
};

/** A plan that does not give its floors starts as one floor, and the panel asks. */
const FIRST_FLOORS = 1;
/** After the last press on "one more", so ten presses are one save. */
const SAVE_REST_MS = 800;
/** The most that the API accepts. */
const MOST_FLOORS = 200;
const NO_SITE: Site = { address: null, northDeg: null, saving: false, error: null, save: null };

export type OutsideShow = "unit" | "building" | "area";

/** The state of "Outside". The panel and the view beside it share it. Null for a home that is not an uploaded plan. */
export function useOutside(building?: PlanBuilding) {
  const placing = usePlacing(building?.site ?? NO_SITE);
  // The home of the person comes first. A plan of a full building has no home of its own.
  const [show, setShow] = useState<OutsideShow>(building?.scope === "building" ? "building" : "unit");
  const [floors, setFloors] = useState<number | null>(null);
  const [floor, setFloor] = useState<number | null>(null);
  const [spin, setSpin] = useState(false);
  const [colour, setColour] = useState<string | null>(null);

  const whole = building?.scope === "building";
  const planFloor = building?.unitFloor ?? null;
  const levels = floors ?? levelsOf(building?.floors ?? FIRST_FLOORS, planFloor);
  const level = whole ? null : Math.min(floor ?? planFloor ?? 0, levels - 1);
  const { shift, balconies } = building ?? {};
  // The same object until something changes, so the map does not build the model again.
  const shape = useMemo<Shape>(
    () => ({ kind: "building", levels, level, shift, balconies: balconies ?? [], colour }),
    [levels, level, shift, balconies, colour]
  );

  /** The person changed the floors, and the plan does not have them yet. */
  const changed = !!building && ((floors !== null && floors !== building.floors) || (!whole && level !== building.unitFloor && (floor !== null || floors !== null)));
  const save = building?.site.save;
  const saveFloors = () => save?.({ floors: levels, ...(level !== null && { unitFloor: level }) });
  useEffect(() => {
    if (!changed) return;
    const timer = window.setTimeout(saveFloors, SAVE_REST_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new number of floors saves, and not each render
  }, [changed, levels, level]);

  return building
    ? {
        building, placing, shape, show, setShow, levels, level, setFloors, setFloor, spin, setSpin, colour, setColour,
        changed, saveFloors,
        unknown: building.floors === null && floors === null,
      }
    : null;
}
export type Outside = NonNullable<ReturnType<typeof useOutside>>;

/** The building on the map, with the buildings around it. "Unit" and "Building" show in the view of the home. */
export function OutsideView({ outside: { building, placing, shape, spin }, sun }: { outside: Outside; sun: SunPoint }) {
  return <PlaceMap placing={placing} home={building.home} shape={shape} sun={sun} spin={spin} />;
}

/** What stands around the building in "Unit" and "Building". */
export type Around = "example" | "loading" | "failed" | "empty" | "real";

export function OutsidePanel({ outside, around, minutes, onMinutes }: { outside: Outside; around: Around; minutes: number; onMinutes: (minutes: number) => void }) {
  const { building, placing, show, setShow, levels, level, setFloors, setFloor, spin, setSpin, colour, setColour, changed, saveFloors, unknown } = outside;
  const { scope, site } = building;
  const part = scope === "unit" ? "unit" : "floor";
  const save = site.save;

  return (
    <div className="space-y-5">
      <h2 className="text-lg">{t.title}</h2>
      <Segments label={t.show} value={show} onChange={setShow}
        options={(["unit", "building", "area"] as const).map((value) => ({ value, label: t.shows[value === "unit" ? part : value] }))} />
      <p className="text-sm text-muted-foreground">{t.help}</p>

      {show === "area" && (
        <div className="space-y-3">
          {site.address && <p className="text-sm break-words">{site.address.name}</p>}
          <PlaceSearch onFound={placing.find} />
          <PlaceControls placing={placing} narrow />
        </div>
      )}

      {show !== "unit" && (
        <div className="space-y-3">
          <Step label={t.floors} value={levels} min={1} max={MOST_FLOORS} onChange={setFloors} />
          {/* A house with one floor has no choice to make. */}
          {level !== null && levels > 1 && scope !== "building" && (
            <>
              <Step label={t.unitFloor[scope]} value={level} min={0} max={levels - 1} onChange={setFloor} />
              <p className="text-sm text-muted-foreground">{t.mark[scope]}</p>
            </>
          )}
          {unknown && <Note>{t.unknown}</Note>}
          {changed && save && (site.error && !site.saving ? (
            <div role="alert" className="space-y-2">
              <p className="text-sm text-destructive">{t.notSaved} {site.error}</p>
              <Button variant="secondary" className="h-control w-full rounded-full" onClick={saveFloors}>{t.save}</Button>
            </div>
          ) : (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner aria-hidden />{t.saving}</p>
          ))}
        </div>
      )}

      <div className="flex min-h-control items-center justify-between gap-3">
        <Label htmlFor="outside-spin">{t.spin}</Label>
        <Switch id="outside-spin" checked={spin} onCheckedChange={setSpin} />
      </div>
      <TimeSlider minutes={minutes} onChange={onMinutes} />
      <section className="space-y-3">
        <h3 className="text-base">{t.colour}</h3>
        <Swatches
          label={t.colour} value={colour ?? ""} onChange={(hex) => setColour(hex === colour ? null : hex)}
          options={PAINTS.slice(0, 12).map(({ id, hex }) => ({ hex, name: word(`paint.${id}`) }))}
        />
        <Note>{t.colourNote}</Note>
      </section>
      <Note>{show !== "unit" && t.repeats} {show === "area" ? t.area : t.around[around]}</Note>
    </div>
  );
}

function Step({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return (
    <div role="group" aria-label={label} className="flex items-center justify-between gap-3">
      <span className="min-w-0 text-sm font-medium">{label}</span>
      <div className="flex shrink-0 items-center gap-2">
        <Button variant="secondary" size="icon" className="size-control rounded-full" aria-label={t.less(label)} disabled={value <= min} onClick={() => onChange(value - 1)}>
          <Minus />
        </Button>
        <span aria-live="polite" className="min-w-14 text-center text-base tabular-nums">{min === 0 && value === 0 ? t.ground : value}</span>
        <Button variant="secondary" size="icon" className="size-control rounded-full" aria-label={t.more(label)} disabled={value >= max} onClick={() => onChange(value + 1)}>
          <Plus />
        </Button>
      </div>
    </div>
  );
}
