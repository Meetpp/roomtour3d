"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getPlanOfLink, getUnitsOfLink, type BuilderToCompare, type SharedPlan } from "@/api";
import { errorText } from "@/features/auth/session";
import { LoadError, SampleBadge } from "@/features/F19/parts";
import { en } from "@/i18n/en";
import { CompareUnits, type Choices, type Spot } from "./compare-units";
import { type Building } from "./facts";
import { pairOf, type Chosen } from "./pair";

const t = en.compare;

/** All units that this builder has here. With one, there is nothing to compare. */
export const unitCount = ({ buildings }: BuilderToCompare) => buildings.reduce((sum, { units }) => sum + units.length, 0);

/** The units of one builder. The plan of a unit comes when the buyer selects it. */
export function CompareBuilder({ builder }: { builder: BuilderToCompare }) {
  // Many units have one plan, so each plan comes only one time.
  const plans = useRef(new Map<string, Promise<SharedPlan>>());
  const load = useCallback(async (a: Spot, b: Spot) => {
    const open = async (spot: Spot): Promise<Chosen> => {
      const building = builder.buildings.find(({ id }) => id === spot.building)!;
      const unit = building.units.find(({ id }) => id === spot.unit)!;
      let plan = plans.current.get(unit.plan_id);
      if (!plan) {
        plan = getPlanOfLink(building.link, unit.plan_id);
        plans.current.set(unit.plan_id, plan);
        // The next try asks again.
        plan.catch(() => plans.current.delete(unit.plan_id));
      }
      return { building, unit, plan: await plan };
    };
    return pairOf(...(await Promise.all([open(a), open(b)])));
  }, [builder]);
  return <CompareUnits buildings={builder.buildings} load={load} />;
}

/** Sample units, until the project has a finished plan. */
export function CompareSample({ building }: { building: Building }) {
  const buildings = useMemo((): Choices[] => (
    [{ id: building.name, name: building.name, units: building.units.map(({ no, floor }) => ({ id: no, name: no, floor })) }]
  ), [building]);
  const load = useCallback(async (a: Spot, b: Spot) => {
    const units = [a, b].map(({ unit }) => building.units.find(({ no }) => no === unit)!);
    return { building: { ...building, units }, names: [a.unit, b.unit] as [string, string] };
  }, [building]);
  return <CompareUnits buildings={buildings} load={load} />;
}

/** A part of the page of a share link. It shows nothing when the link has only one unit. */
export function CompareLink({ link }: { link: string }) {
  const [builder, setBuilder] = useState<BuilderToCompare | null>(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let here = true;
    getUnitsOfLink(link).then(
      (found) => here && setBuilder(found),
      (cause) => here && setError(errorText(cause)),
    );
    return () => {
      here = false;
    };
  }, [link, tries]);

  if (!error && (!builder || unitCount(builder) < 2)) return null;
  return (
    <CompareSection more={builder && builder.buildings.length > 1 ? t.otherBuildings(builder.name) : ""} sample={!!builder?.buildings.some((one) => one.is_sample)}>
      {error ? (
        <LoadError text={error} retry={() => {
          setError("");
          setTries(tries + 1);
        }} />
      ) : (
        <CompareBuilder builder={builder!} />
      )}
    </CompareSection>
  );
}

export function CompareSection({ more = "", sample = false, notice, children }: {
  more?: string; sample?: boolean; notice?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <section aria-labelledby="compare-title" className="space-y-6 border-t border-border pt-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h2 id="compare-title" className="text-xl">{t.title}</h2>
          <p className="text-sm text-muted-foreground">{t.text} {more}</p>
        </div>
        {sample && <SampleBadge />}
        {notice}
      </div>
      {children}
    </section>
  );
}
