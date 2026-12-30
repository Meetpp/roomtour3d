import { boundary, FROM_PLAN, sideOf, type Level, type Room, type RoomType } from "./home.ts";
import { isModel, MODELS, type ModelStyle } from "./models.ts";

export type Rotation = 0 | 90 | 180 | 270;
/** x and y are the centre. At rotation 0 the back of the item is at the top of the plan. */
export type Item = {
  id: string; type: ItemType; name: string; roomId: string;
  x: number; y: number; w: number; d: number; h: number; rot: Rotation;
  /** True when the user added it. False for the basic furniture of the home. */
  added: boolean;
  /** One of STYLES[type]. Without it, the first one. */
  style?: Style;
  /** The colour of the fabric. */
  fabric?: string;
};

export type ItemType =
  | "sofa" | "doubleBed" | "singleBed" | "diningTable" | "coffeeTable" | "wardrobe" | "desk" | "tvUnit"
  | "kitchenCounter" | "toilet" | "basin" | "shower" | "armchair" | "plant" | "rug" | "floorLamp" | "custom"
  | "chair" | "ottoman" | "sideTable" | "shelf" | "sideboard" | "hangingLamp";

/** Standard sizes in metres: width, depth, height. The dining table includes its chairs. */
export const SIZES: Record<ItemType, { w: number; d: number; h: number }> = {
  sofa: { w: 2.1, d: 0.9, h: 0.85 },
  doubleBed: { w: 1.6, d: 2.05, h: 1 },
  singleBed: { w: 1, d: 2.05, h: 0.9 },
  diningTable: { w: 1.6, d: 1.7, h: 0.76 },
  coffeeTable: { w: 1.1, d: 0.6, h: 0.42 },
  wardrobe: { w: 1.6, d: 0.6, h: 2.1 },
  desk: { w: 1.2, d: 0.6, h: 0.75 },
  tvUnit: { w: 1.6, d: 0.4, h: 0.5 },
  kitchenCounter: { w: 2.4, d: 0.6, h: 0.9 },
  toilet: { w: 0.4, d: 0.65, h: 0.8 },
  basin: { w: 0.5, d: 0.42, h: 0.85 },
  shower: { w: 0.8, d: 0.8, h: 2 },
  armchair: { w: 0.8, d: 0.9, h: 1 },
  plant: { w: 0.6, d: 0.6, h: 0.85 },
  rug: { w: 2.4, d: 1.7, h: 0.02 },
  floorLamp: { w: 0.4, d: 0.4, h: 1.6 },
  custom: { w: 1, d: 0.6, h: 1 },
  chair: MODELS.oakChair,
  ottoman: MODELS.greyPouf,
  sideTable: MODELS.midCentury,
  shelf: MODELS.openShelf,
  sideboard: MODELS.chequer,
  hangingLamp: MODELS.goldBranches,
};
export const USER_TYPES: ItemType[] = [
  "sofa", "armchair", "coffeeTable", "tvUnit", "rug", "floorLamp", "plant", "doubleBed", "singleBed", "wardrobe",
  "desk", "diningTable", "chair", "ottoman", "sideTable", "shelf", "sideboard", "hangingLamp", "kitchenCounter", "custom",
];

export type Style =
  | "straight" | "corner" | "curved" | "padded" | "wood" | "marble" | "round" | "fluted" | "gloss" | "floating" | "cabinet"
  | "base" | "tall" | "lounge" | "plain" | "border" | "pattern" | ModelStyle;
/** The models of each type. The first one is the standard. */
const DRAWN: Partial<Record<ItemType, readonly Style[]>> = {
  sofa: ["straight", "corner", "curved"],
  doubleBed: ["padded", "wood"],
  singleBed: ["padded", "wood"],
  diningTable: ["marble", "wood"],
  coffeeTable: ["round", "wood"],
  wardrobe: ["fluted", "gloss"],
  tvUnit: ["floating"],
  kitchenCounter: ["base", "tall"],
  rug: ["plain", "border", "pattern"],
};
/** The models of each type. The real products come first, then the ones that the app draws in any fabric. */
export const STYLES = { ...DRAWN } as Partial<Record<ItemType, readonly Style[]>>;
for (const style of (Object.keys(MODELS) as ModelStyle[]).reverse()) {
  const type = MODELS[style].type;
  STYLES[type] = [style, ...(STYLES[type] ?? [])];
}
/** The model of an item. An item from before the real products has no name for its model, so it keeps its old look. */
export const styleOf = (i: Pick<Item, "type" | "style">): Style | undefined => i.style ?? (i.type === "armchair" ? "wood" : DRAWN[i.type]?.[0]);
const STYLE_SIZES: Partial<Record<`${ItemType}-${Style}`, { w: number; d: number; h: number }>> = {
  "sofa-corner": { w: 2.6, d: 1.6, h: 0.85 },
  "coffeeTable-round": { w: 0.9, d: 0.9, h: 0.4 },
  "tvUnit-floating": { w: 1.8, d: 0.4, h: 0.45 },
  "kitchenCounter-tall": { w: 2.4, d: 0.6, h: 2.2 },
};
export function styleSize(type: ItemType, style?: Style): { w: number; d: number; h: number } {
  if (isModel(type, style)) {
    const { w, d, h } = MODELS[style];
    return { w, d, h };
  }
  const { w, d, h } = (style && STYLE_SIZES[`${type}-${style}`]) || SIZES[type];
  return { w, d, h };
}
/** Types with a fabric that the user can change. */
export const SOFT: readonly ItemType[] = ["sofa", "doubleBed", "singleBed", "diningTable", "rug"];
/** The side of the plan behind the item. */
export const BACK = { 0: "top", 90: "right", 180: "bottom", 270: "left" } as const;

export const WALK = 0.6; // FR-4.5
const EPS = 0.005;

type Box = { x1: number; y1: number; x2: number; y2: number };
const overlaps = (a: Box, b: Box) =>
  a.x1 < b.x2 - EPS && a.x2 > b.x1 + EPS && a.y1 < b.y2 - EPS && a.y2 > b.y1 + EPS;

type Pose = Pick<Item, "x" | "y" | "w" | "d" | "rot">;
export function footprint(p: Pose): Box {
  const [w, d] = p.rot % 180 ? [p.d, p.w] : [p.w, p.d];
  return { x1: p.x - w / 2, y1: p.y - d / 2, x2: p.x + w / 2, y2: p.y + d / 2 };
}

/** True if the back of the item is on a wall, with no door and no window there. */
export function hasWallBehind(level: Level, r: Room, item: Pose): boolean {
  const side = BACK[item.rot], b = boundary(r, side), f = footprint(item);
  const [from, to, edge] = b.horizontal ? [f.x1, f.x2, side === "top" ? f.y1 : f.y2] : [f.y1, f.y2, side === "left" ? f.x1 : f.x2];
  return Math.abs(edge - b.at) < 0.15 && !level.openings.some((o) => {
    const at = b.horizontal ? o.x : o.y;
    return sideOf(r, o) === side && at - o.width / 2 < to && at + o.width / 2 > from;
  });
}

/** Depth of the seat of a corner sofa, and width of its long part. */
export const SEAT = 0.95;

/** The parts of the floor that the item covers. A corner sofa leaves its inner corner free. */
export function solids(i: Pose & Pick<Item, "type" | "style">): Box[] {
  if (NO_FLOOR.includes(i.type)) return [];
  const all = footprint(i);
  if (i.type !== "sofa" || i.style !== "corner" || i.d <= SEAT || i.w <= SEAT) return [all];
  // At rotation 0 the seats are along the top, and the long part is on the left.
  const { x1, y1, x2, y2 } = all;
  const back = { 0: { ...all, y2: y1 + SEAT }, 90: { ...all, x1: x2 - SEAT }, 180: { ...all, y1: y2 - SEAT }, 270: { ...all, x2: x1 + SEAT } }[i.rot];
  const long = { 0: { ...all, x2: x1 + SEAT }, 90: { ...all, y2: y1 + SEAT }, 180: { ...all, x1: x2 - SEAT }, 270: { ...all, y1: y2 - SEAT } }[i.rot];
  return [back, long];
}

/** The floor in front of each door that must stay free. */
export function doorZones(level: Level, r: Room): Box[] {
  return level.openings.flatMap((o) => {
    const side = o.kind === "window" ? null : sideOf(r, o);
    if (!side) return [];
    const depth = Math.min(o.width, 0.9);
    const half = o.width / 2;
    if (boundary(r, side).horizontal) {
      return [{ x1: o.x - half, x2: o.x + half, y1: side === "top" ? r.y : r.y + r.d - depth, y2: side === "top" ? r.y + depth : r.y + r.d }];
    }
    return [{ y1: o.y - half, y2: o.y + half, x1: side === "left" ? r.x : r.x + r.w - depth, x2: side === "left" ? r.x + depth : r.x + r.w }];
  });
}

/** Free distance from the footprint to the nearest wall or item, on each side of the plan. */
function gaps(box: Box, r: Room, others: Box[]) {
  const crossX = others.filter((o) => o.x1 < box.x2 - EPS && o.x2 > box.x1 + EPS);
  const crossY = others.filter((o) => o.y1 < box.y2 - EPS && o.y2 > box.y1 + EPS);
  return {
    top: box.y1 - Math.max(r.y, ...crossX.filter((o) => o.y2 <= box.y1 + EPS).map((o) => o.y2)),
    bottom: Math.min(r.y + r.d, ...crossX.filter((o) => o.y1 >= box.y2 - EPS).map((o) => o.y1)) - box.y2,
    left: box.x1 - Math.max(r.x, ...crossY.filter((o) => o.x2 <= box.x1 + EPS).map((o) => o.x2)),
    right: Math.min(r.x + r.w, ...crossY.filter((o) => o.x1 >= box.x2 - EPS).map((o) => o.x1)) - box.x2,
  };
}

/**
 * Free floor beside the long side of the item. An item that cuts the room into two parts,
 * with no way around it, gets the width of the way around.
 */
function clearance(box: Box, r: Room, others: Box[]): number {
  const g = gaps(box, r, others);
  const wide = box.x2 - box.x1 >= box.y2 - box.y1;
  const [front, back, left, right] = wide ? [g.top, g.bottom, g.left, g.right] : [g.left, g.right, g.top, g.bottom];
  const beside = Math.max(front, back);
  return Math.min(front, back) > WALK ? Math.min(beside, Math.max(left, right)) : beside;
}

export type FitResult =
  | { fit: "fits"; free: number }
  | { fit: "tight"; free: number }
  | { fit: "no"; reason: "tooLong"; by: number }
  | { fit: "no"; reason: "tooHigh"; by: number }
  | { fit: "no"; reason: "tooBig" | "door" | "items" | "wall" };

const inside = (box: Box, r: Room) =>
  box.x1 >= r.x - EPS && box.y1 >= r.y - EPS && box.x2 <= r.x + r.w + EPS && box.y2 <= r.y + r.d + EPS;

const verdict = (free: number): FitResult => ({ fit: free + EPS >= WALK ? "fits" : "tight", free: Math.max(0, free) });

function sizeProblem(size: { w: number; d: number; h: number }, r: Room, ceiling: number): FitResult | null {
  if (size.h > ceiling + EPS) return { fit: "no", reason: "tooHigh", by: size.h - ceiling };
  const long = Math.max(size.w, size.d) - Math.max(r.w, r.d);
  if (long > EPS) return { fit: "no", reason: "tooLong", by: long };
  const fits = (size.w <= r.w + EPS && size.d <= r.d + EPS) || (size.d <= r.w + EPS && size.w <= r.d + EPS);
  return fits ? null : { fit: "no", reason: "tooBig" };
}

/** True for furniture that the uploaded plan draws. */
export const isFromPlan = (item: Pick<Item, "id">) => item.id.includes(FROM_PLAN);

/** Check an item at the place where it is now. The architect's own place is never wrong, only tight. */
export function checkItem(item: Item, level: Level, items: Item[], ceiling: number): FitResult {
  const result = check(item, level, items, ceiling);
  if (result.fit !== "no" || !isFromPlan(item)) return result;
  const drawn = level.furniture?.find((i) => i.id === item.id);
  return drawn && drawn.x === item.x && drawn.y === item.y && drawn.rot === item.rot ? verdict(0) : result;
}

function check(item: Item, level: Level, items: Item[], ceiling: number): FitResult {
  const r = level.rooms.find((x) => x.id === item.roomId);
  if (!r) return { fit: "no", reason: "wall" };
  const problem = sizeProblem(item, r, ceiling);
  if (problem) return problem;
  const box = footprint(item);
  if (!inside(box, r)) return { fit: "no", reason: "wall" };
  // A door opens above a rug, and other furniture can stand on it.
  if (NO_FLOOR.includes(item.type)) return verdict(WALK);
  const others = items.filter((i) => i.id !== item.id && i.roomId === r.id).flatMap(solids);
  const parts = solids(item);
  if (others.some((o) => parts.some((p) => overlaps(p, o)))) return { fit: "no", reason: "items" };
  if (doorZones(level, r).some((z) => parts.some((p) => overlaps(p, z)))) return { fit: "no", reason: "door" };
  return verdict(clearance(box, r, others));
}

/** Where an item is after the user drops it. If it does not fit, it is back at `from`. `from` is null for a new item. */
export const landed = (item: Item, from: Item | null, level: Level, items: Item[], ceiling: number): Item | null =>
  checkItem(item, level, items, ceiling).fit === "no" ? from : item;

/** Types that stand in the middle of a room. */
export const MIDDLE: readonly ItemType[] = ["diningTable", "coffeeTable", "rug", "hangingLamp"];
/** Types that leave the floor free: a rug lies on it, and a lamp hangs from the ceiling. */
export const NO_FLOOR: readonly ItemType[] = ["rug", "hangingLamp"];

/** The place in the room for an item that the user drops at this point: inside the walls, with its back to the nearest wall. */
export function placeAt(size: Pick<Item, "type" | "w" | "d">, r: Room, px: number, py: number): Pose {
  const walls = ([[0, py - r.y], [90, r.x + r.w - px], [180, r.y + r.d - py], [270, px - r.x]] as [Rotation, number][]).sort((a, b) => a[1] - b[1]);
  const rot = MIDDLE.includes(size.type) ? 0 : walls[0][0];
  const [w, d] = rot % 180 ? [size.d, size.w] : [size.w, size.d];
  // The edges move in steps of 5 cm. Near a wall, the item touches it.
  const along = (p: number, half: number, min: number, max: number) => {
    if (max - min < 2 * half) return (min + max) / 2;
    const low = p - half - min, high = max - p - half;
    if (Math.min(low, high) < 0.25) return low < high ? min + half : max - half;
    return +(min + half + Math.round(low * 20) / 20).toFixed(3);
  };
  return { x: along(px, w / 2, r.x, r.x + r.w), y: along(py, d / 2, r.y, r.y + r.d), w: size.w, d: size.d, rot };
}

/** Look for the best free place in the room, against a wall if possible. */
export function findPlace(
  size: { w: number; d: number; h: number }, level: Level, r: Room, items: Item[], ceiling: number, middle = false, facing?: Rotation,
): { result: FitResult; pose?: Pose } {
  const problem = sizeProblem(size, r, ceiling);
  if (problem) return { result: problem };
  const others = items.filter((i) => i.roomId === r.id).flatMap(solids);
  const doors = doorZones(level, r);
  const windows = level.openings.filter((o) => o.kind === "window").flatMap((o) => { const side = sideOf(r, o); return side ? [{ o, side }] : []; });
  const steps = (from: number, to: number) => {
    const list: number[] = [];
    for (let v = from; v < to - 0.001; v += 0.1) list.push(v);
    return [...list, to];
  };
  let best: { score: number; pose: Pose; free: number } | undefined;
  let passedDoors = false;
  for (const rot of [0, 90, 180, 270] as Rotation[]) {
    const [w, d] = rot % 180 ? [size.d, size.w] : [size.w, size.d];
    if (w > r.w + EPS || d > r.d + EPS) continue;
    for (const x of steps(r.x + w / 2, r.x + r.w - w / 2)) {
      for (const y of steps(r.y + d / 2, r.y + r.d - d / 2)) {
        const pose = { x, y, w: size.w, d: size.d, rot };
        const box = footprint(pose);
        if (doors.some((z) => overlaps(box, z))) continue;
        passedDoors = true;
        if (others.some((o) => overlaps(box, o))) continue;
        const free = clearance(box, r, others);
        const offX = Math.abs(x - (r.x + r.w / 2));
        const offY = Math.abs(y - (r.y + r.d / 2));
        let score = Math.min(free, 1.2);
        if (middle) score -= offX + offY;
        else {
          const back = { 0: box.y1 - r.y, 90: r.x + r.w - box.x2, 180: r.y + r.d - box.y2, 270: box.x1 - r.x }[rot];
          if (back < EPS) score += 3;
          if (rot === facing) score += 1;
          score -= 0.1 * (rot % 180 ? offY : offX);
          const backSide = BACK[rot];
          // A high item must not stand in front of a window.
          if (size.h > 1.2 && windows.some((v) => v.side === backSide && (rot % 180 ? Math.abs(v.o.y - y) < (d + v.o.width) / 2 : Math.abs(v.o.x - x) < (w + v.o.width) / 2))) score -= 2;
        }
        if (!best || score > best.score) best = { score, pose, free };
      }
    }
  }
  if (best) return { result: verdict(best.free), pose: best.pose };
  return { result: { fit: "no", reason: passedDoors ? "items" : "door" } };
}

const BASIC: Partial<Record<RoomType, ItemType[]>> = {
  living: ["sofa", "tvUnit", "coffeeTable"],
  mainBedroom: ["doubleBed", "wardrobe"],
  bedroom: ["doubleBed", "wardrobe"],
  kitchen: ["kitchenCounter"],
  dining: ["diningTable"],
  toilet: ["toilet", "basin", "shower"],
};

/** A living room with a place to eat, such as "LIVING/DINING". */
export const isLivingDining = (r: Room) => r.type === "living" && /\bdin/i.test(r.name);

/** A room needs these, also when we could not find them in the drawing. */
const NEEDED: readonly ItemType[] = ["sofa", "doubleBed", "kitchenCounter", "toilet", "basin"];

/** FR-7.1: basic furniture for each room type. An item that has no good place is left out.
 *  A room of an uploaded plan gets what the plan draws, at its place and in its size. */
export function basicFurniture(levels: Level[], ceiling: number, nameOf: (type: ItemType) => string): Item[] {
  const items: Item[] = [];
  for (const level of levels) {
    for (const r of level.rooms) {
      const drawn = level.furniture?.filter((i) => i.roomId === r.id) ?? [];
      for (const i of drawn) items.push({ ...i, name: nameOf(i.type), h: SIZES[i.type].h, added: false });
      for (const type of [...(BASIC[r.type] ?? []), ...(isLivingDining(r) ? ["diningTable" as const] : [])]) {
        if (drawn.length && (!NEEDED.includes(type) || drawn.some((i) => i.type === type))) continue;
        const size = SIZES[type];
        // The TV stands opposite the sofa.
        const sofa = type === "tvUnit" ? items.find((i) => i.roomId === r.id && i.type === "sofa") : undefined;
        const facing = sofa && (((sofa.rot + 180) % 360) as Rotation);
        const { result, pose } = findPlace(size, level, r, items, ceiling, type === "diningTable" || type === "coffeeTable", facing);
        if (pose && result.fit !== "no") {
          items.push({ id: `${r.id}-${type}`, type, name: nameOf(type), roomId: r.id, ...size, ...pose, added: false });
        }
      }
    }
  }
  return items;
}
