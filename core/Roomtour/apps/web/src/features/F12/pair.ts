import type { BuildingToCompare, PlanHome, SharedPlan, UnitToCompare } from "@/api";
import type { HomeDesign } from "../F4-F8/plan-design.ts";
import type { Home, Side } from "../F4-F8/home.ts";
import { PLACE_UNTIL_SET, toExplorerHome } from "../plan-to-home/to-explorer.ts";
import { unitOf } from "./building.ts";
import type { Building, Unit } from "./facts.ts";

/** One unit that the buyer selected, with its plan. */
export type Chosen = { building: BuildingToCompare; unit: UnitToCompare; plan: SharedPlan };

/** The two selected units, as `compareUnits` reads them. Their names are always different. */
export function pairOf(a: Chosen, b: Chosen): { building: Building; names: [string, string] } {
  const apart = a.building.id !== b.building.id;
  const called = ({ unit, building }: Chosen) => (apart ? `${unit.name}, ${building.name}` : unit.name);
  const names: [string, string] = [called(a), called(b)];
  if (names[0] === names[1]) names[1] += " (2)";
  // A comparison has one currency. A price in a different one does not show.
  const currency = a.unit.currency ?? a.plan.currency ?? b.unit.currency ?? b.plan.currency ?? "INR";

  const about = ({ building, plan }: Chosen) => {
    const { place } = toExplorerHome(plan, plan.home);
    return {
      name: building.name,
      address: building.address,
      floors: building.floors ?? plan.home.floors,
      place: place === PLACE_UNTIL_SET ? null : place,
    };
  };
  const [first, second] = [about(a), about(b)];
  const one = (chosen: Chosen, no: string, of: typeof first): Unit => {
    const { unit, plan } = chosen;
    const { amount, code } = unit.price === null
      ? { amount: plan.price, code: plan.currency } : { amount: unit.price, code: unit.currency };
    const made = unitOf(unit.mirrored ? mirrored(plan) : plan, no, code === currency ? amount : null);
    return { ...made, floor: unit.floor ?? made.floor, ...(apart && { of }) };
  };
  return {
    building: {
      name: first.name,
      floors: first.floors ?? second.floors,
      currency,
      place: first.place ?? second.place,
      units: [one(a, names[0], first), one(b, names[1], second)],
    },
    names,
  };
}

const OTHER_SIDE: Record<Side, Side> = { left: "right", right: "left", top: "top", bottom: "bottom" };
const turned = <T extends number>(turn: T) => ((360 - turn) % 360) as T;

/** The plan as in a mirror: left is right. The top of the plan still looks in the same direction. */
export function mirrored(plan: SharedPlan): SharedPlan {
  const { home, design } = plan;
  const xs = home.rooms.flatMap(({ corners }) => corners.map(([x]) => x));
  const left = Math.min(...xs), right = Math.max(...xs);
  const flip = (x: number) => left + right - x;
  const flipped: PlanHome = {
    ...home,
    rooms: home.rooms.map((room) => ({ ...room, corners: room.corners.map(([x, y]): [number, number] => [flip(x), y]) })),
    openings: home.openings.map((opening) => ({ ...opening, x: flip(opening.x) })),
    wallBlocks: home.wallBlocks.map(({ x1, x2, ...block }) => ({ ...block, x1: flip(x2), x2: flip(x1) })),
    furniture: home.furniture.map((piece) => ({ ...piece, x: flip(piece.x), turn: turned(piece.turn) })),
  };
  return { ...plan, home: flipped, design: design && mirroredDesign(design, right - left) };
}

/** The saved furniture and colours go to the other side too. The design counts from the left edge of the plan. */
function mirroredDesign(design: HomeDesign, width: number): HomeDesign {
  const walls = <T,>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).map(([key, value]) => {
    const [room, side] = key.split(":");
    return [side in OTHER_SIDE ? `${room}:${OTHER_SIDE[side as Side]}` : key, value];
  }));
  return {
    ...design,
    items: design.items.map((item) => ({ ...item, x: width - item.x, rot: turned(item.rot) })),
    wallColours: walls(design.wallColours),
    walls: walls(design.walls),
    rooms: Object.fromEntries(Object.entries(design.rooms).map(([id, look]) => (
      [id, { ...look, feature: OTHER_SIDE[look.feature] ?? look.feature }]))),
  };
}

/** The unit as a home of the 3D view. Null: there is no plan yet. */
export function homeOf(unit: Unit, building: Building): Home | null {
  if (!unit.levels.length) return null;
  const { place, floors } = unit.of ?? building;
  return {
    id: unit.no,
    kind: "flat",
    name: unit.no,
    place: place ?? PLACE_UNTIL_SET,
    northDeg: unit.northDeg ?? 0,
    ceiling: unit.ceiling ?? 2.7,
    sharedSides: unit.sharedSides,
    floors: Math.max(1, floors ?? 1),
    unitFloor: unit.floor ?? 0,
    price: { amount: 0, currency: building.currency },
    layouts: unit.levels,
  };
}

/** The key in the address of a share link: ".../s/KEY". Null: this text is not such a link. */
export function keyOfLink(text: string): string | null {
  const found = /\/s\/([^/?#\s]+)/.exec(text)?.[1];
  if (!found) return null;
  try {
    return decodeURIComponent(found);
  } catch {
    return null;
  }
}
