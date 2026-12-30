import type { SharedHome, SharedPlan } from "@/api";
import { PLACE_UNTIL_SET, toExplorerHome } from "../plan-to-home/to-explorer.ts";
import type { Building, Unit } from "./facts.ts";
import { ONE_HOME, SAMPLE_BUILDING } from "./sample-units.ts";

type Shared = Pick<SharedHome, "name" | "organization_name" | "plans">;

/** The units that a share link opens: each finished plan of the project is one unit. */
export function buildingOf({ name, organization_name, plans }: Shared): Building {
  if (!plans.length) return organization_name === null ? ONE_HOME : SAMPLE_BUILDING;

  const floors = new Set(plans.flatMap(({ home }) => home.floors ?? []));
  const places = plans.map((plan) => toExplorerHome(plan, plan.home).place);
  const names = unitNames(plans);
  // A comparison has one currency. A price in a different one does not show.
  const currency = plans.find((plan) => plan.currency)?.currency ?? "INR";
  return {
    name,
    floors: floors.size === 1 ? [...floors][0] : null,
    currency,
    place: places.find((place) => place !== PLACE_UNTIL_SET) ?? null,
    units: plans.map((plan, index) => unitOf(plan, names[index], plan.currency === currency ? plan.price : null)),
  };
}

/** The buyer selects a unit by its name, so the second plan with the same name gets a number. */
function unitNames(plans: SharedPlan[]): string[] {
  const used = new Set<string>();
  return plans.map(({ name }) => {
    let own = name;
    for (let count = 2; used.has(own); count++) own = `${name} (${count})`;
    used.add(own);
    return own;
  });
}

export function unitOf(plan: SharedPlan, no: string, price: number | null): Unit {
  const { rooms, unitFloor, northDeg, wallHeight } = plan.home;
  // The same rooms as in the 3D view, so both screens say the same about the sun and the air.
  const { layouts, sharedSides } = toExplorerHome(plan, plan.home);
  const placed = layouts.flatMap((layout) => layout.rooms);
  return {
    no,
    floor: unitFloor,
    price,
    northDeg,
    sharedSides,
    ceiling: wallHeight,
    design: plan.design,
    levels: layouts.map((layout, index) => ({ index, ...layout })),
    outside: placed.filter(({ balcony }) => balcony).map(({ id }) => id),
    partOf: Object.fromEntries(placed.flatMap(({ id }) => {
      const whole = rooms.find((room) => id.startsWith(`${room.id}-part-`));
      return whole ? [[id, whole.id]] : [];
    })),
  };
}
