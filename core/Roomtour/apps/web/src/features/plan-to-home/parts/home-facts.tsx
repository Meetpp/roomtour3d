"use client";

import { useMemo, type ReactNode } from "react";
import type { PlanHome, PlanScope } from "@/api";
import { cn } from "@/lib/utils";
import { en } from "@/i18n/en";
import { inFeet, toHome } from "../plan-home";
import { AddressSearch } from "./address-search";
import { MapButton } from "./map/map-button";
import { Choice } from "./room-editor";
import { LengthInput, ValueInput } from "./value-input";

const t = en.planCheck;

const NORTH = [
  ["", "Not known"], ["0", "Top of the plan"], ["315", "Top right corner"], ["270", "Right"], ["225", "Bottom right corner"],
  ["180", "Bottom"], ["135", "Bottom left corner"], ["90", "Left"], ["45", "Top left corner"],
] as const;

const TITLES: Record<PlanScope, string> = { unit: "About the home", floor: "About the floor", building: "About the building" };

type Props = {
  home: PlanHome;
  scope: PlanScope;
  disabled: boolean;
  saving: boolean;
  error: string | null;
  /** The units of a project need the floors, so they are not optional then. */
  needsFloors?: boolean;
  onHome: (edit: (home: PlanHome) => PlanHome) => void;
  /** More questions about the same home. */
  children?: ReactNode;
};

/** What belongs to the whole home and not to one room. */
export function HomeFacts({ home, scope, disabled, saving, error, needsFloors = false, onHome, children }: Props) {
  const floorLabel = (label: string) => (needsFloors ? label : t.optional(label));
  const set = (values: Partial<PlanHome>) => onHome((last) => ({ ...last, ...values }));
  const model = useMemo(() => toHome({ id: "plan", name: "" }, home), [home]);
  const wholeNumber = (text: string, min: number, save: (value: number | null) => void) => {
    if (text === "") return save(null);
    const value = Number(text);
    if (!Number.isInteger(value) || value < min || value > 200) return `Write a number from ${min} to 200.`;
    save(value);
  };
  // northDeg is the compass direction of the top. The person says where north is.
  // The map gives an exact direction, which is mostly not one of the eight in the list.
  const north = home.northDeg === null ? "" : String(home.northDeg);
  const directions = NORTH.some(([value]) => value === north)
    ? [...NORTH]
    : [...NORTH, [north, `Set on the map (${Math.round(home.northDeg ?? 0)}°)`] as const];

  return (
    <section className="panel min-w-0 space-y-4 p-4">
      <h2 className="text-sm font-medium">{TITLES[scope]}</h2>
      <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2", scope !== "building" && "xl:grid-cols-3")}>
        <Choice
          label="Show sizes in" value={inFeet(home.unit) ? "ft" : "m"} disabled={disabled}
          options={[["m", "Metres"], ["ft", "Feet and inches"]]}
          onChange={(unit) => set({ unit: unit as "m" | "ft" })}
        />
        <LengthInput
          label="Wall height" metres={home.wallHeight} unit={home.unit} min={1.8} disabled={disabled}
          onSave={(wallHeight) => set({ wallHeight })}
        />
        <Choice
          label={t.optional("North is at")} value={north} disabled={disabled} options={directions}
          onChange={(value) => set({ northDeg: value === "" ? null : Number(value) })}
        />
        <ValueInput
          label={scope === "building" ? "Floors in the building" : floorLabel("Floors in the building")} inputMode="numeric" value={home.floors?.toString() ?? ""} disabled={disabled}
          onSave={(text) => wholeNumber(text, 1, (floors) => set({ floors }))}
        />
        {scope !== "building" && (
          <ValueInput
            label={floorLabel(scope === "floor" ? "Number of this floor" : "Floor of this home")} inputMode="numeric"
            placeholder="0 is the ground floor" value={home.unitFloor?.toString() ?? ""} disabled={disabled}
            onSave={(text) => wholeNumber(text, 0, (unitFloor) => set({ unitFloor }))}
          />
        )}
      </div>
      <p className="text-sm text-muted-foreground">{t.why}</p>
      <AddressSearch
        address={home.address} disabled={disabled}
        onFound={({ name, lat, lon }) => set({ address: { name: name.slice(0, 400), lat, lon, timezone: null } })}
      >
        {/* The field above finds the place. The map only corrects the plot, so it needs a search only without a place. */}
        <MapButton
          home={model} search={typeof home.address?.lat !== "number"}
          site={{ address: home.address, northDeg: home.northDeg, saving, error, save: disabled ? null : set }}
        />
      </AddressSearch>
      {children}
    </section>
  );
}
