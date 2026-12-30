/**
 * Between the home format of the API (metres, corners, openings on walls) and the format of
 * these screens (centimetres, rectangles, openings on a side of a room).
 */

import type { LengthUnit, Plan, PlanHome, PlanOpening, PlanRoom } from "@/api";
import type { Home, Opening } from "./sample";

export type Side = Opening["wall"];

export const SIDES: { side: Side; label: string }[] = [
  { side: "north", label: "Top" },
  { side: "east", label: "Right" },
  { side: "south", label: "Bottom" },
  { side: "west", label: "Left" },
];

/** The server puts an opening on a wall, so it is almost exactly on the line. */
const ON_WALL = 0.16;

/** ponytail: an L shape becomes the rectangle around it. The reader finds only rectangles today. */
export function boxOf(room: PlanRoom) {
  const xs = room.corners.map(([x]) => x);
  const ys = room.corners.map(([, y]) => y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, depth: Math.max(...ys) - top };
}

/**
 * The walls of a room by name. `wall` is the number that the API uses: wall n goes from corner n
 * to the next one. A name that repeats, as in an L shape, gets a number from the left or the top.
 */
export function wallsOf(room: PlanRoom): { wall: number; label: string }[] {
  const sides = room.corners.map(([x1, y1], wall) => {
    const [x2, y2] = room.corners[(wall + 1) % room.corners.length];
    return { wall, x: (x1 + x2) / 2, y: (y1 + y2) / 2, dx: x2 - x1, dy: y2 - y1, turn: x1 * y2 - x2 * y1 };
  });
  // y goes down, so a positive area means that the corners go clockwise on the screen.
  const way = sides.reduce((sum, { turn }) => sum + turn, 0) < 0 ? -1 : 1;
  const named = sides
    .filter(({ dx, dy }) => Math.hypot(dx, dy) > 0.001)
    .map((side) => {
      const [dx, dy] = [side.dx * way, side.dy * way];
      const flat = Math.abs(dy) <= Math.abs(dx) * 0.05;
      const upright = Math.abs(dx) <= Math.abs(dy) * 0.05;
      const name = flat ? (dx > 0 ? "Top" : "Bottom") : upright ? (dy > 0 ? "Right" : "Left") : "Slanted";
      return { ...side, name, order: upright ? side.y : side.x };
    });
  return named.map(({ wall, name, order }) => {
    const same = named.filter((other) => other.name === name);
    const before = same.filter((other) => other.order < order || (other.order === order && other.wall < wall));
    return { wall, label: same.length > 1 ? `${name} ${before.length + 1}` : name };
  });
}

const lies = (side: Side) => side === "north" || side === "south";

/** The side of this room that holds the opening, and the distance from the left or top corner. */
export function placeOf(room: PlanRoom, opening: PlanOpening): { side: Side; offset: number } | null {
  const { left, top, width, depth } = boxOf(room);
  let best: { side: Side; offset: number; far: number } | null = null;
  for (const { side } of SIDES) {
    const line = { north: top, south: top + depth, west: left, east: left + width }[side];
    const far = Math.abs((lies(side) ? opening.y : opening.x) - line);
    const along = lies(side) ? opening.x - left : opening.y - top;
    const inside = along > 0 && along < (lies(side) ? width : depth);
    if (inside && far <= ON_WALL && (!best || far < best.far)) {
      best = { side, offset: Math.max(0, along - opening.width / 2), far };
    }
  }
  return best && { side: best.side, offset: best.offset };
}

/** The centre of an opening on a side of a room. */
export function centreOn(room: PlanRoom, side: Side, offset: number, width: number) {
  const box = boxOf(room);
  const length = lies(side) ? box.width : box.depth;
  const along = Math.min(Math.max(offset, 0), Math.max(length - width, 0)) + width / 2;
  if (lies(side)) return { x: box.left + along, y: side === "north" ? box.top : box.top + box.depth };
  return { x: side === "west" ? box.left : box.left + box.width, y: box.top + along };
}

export function openingsOf(home: PlanHome, room: PlanRoom) {
  return home.openings.flatMap((opening) => {
    const place = placeOf(room, opening);
    return place ? [{ opening, ...place }] : [];
  });
}

const cm = (metres: number) => Math.round(metres * 100);

/** A space between rooms that the server added: a hall that prints no size. A foyer prints one. */
export const isPassage = (room: PlanRoom) => room.type === "hall" && !room.printedSize;

/** From the middle of the full plan to the middle of a part of it, in metres. A 3D model stands on its own middle. */
export function shiftOf(full: PlanHome, part: PlanHome): [number, number] {
  const middle = (home: PlanHome, axis: 0 | 1) => {
    const all = home.rooms.flatMap((room) => room.corners.map((corner) => corner[axis]));
    return (Math.min(...all) + Math.max(...all)) / 2;
  };
  return [middle(part, 0) - middle(full, 0), middle(part, 1) - middle(full, 1)];
}

/** The home as the plan drawing and the 3D scenes read it. */
export function toHome(plan: Pick<Plan, "id" | "name">, home: PlanHome): Home {
  const boxes = home.rooms.map(boxOf);
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  return {
    id: plan.id,
    name: plan.name,
    source: plan.name,
    wallHeight: cm(home.wallHeight),
    rooms: home.rooms.map((room, index) => ({
      id: room.id,
      name: room.name,
      x: cm(boxes[index].left - left),
      y: cm(boxes[index].top - top),
      width: cm(boxes[index].width),
      depth: cm(boxes[index].depth),
      confidence: room.note ? 0.5 : 1,
      // The server adds the space between rooms as a hall with no printed size.
      open: isPassage(room),
      openings: openingsOf(home, room).map(({ opening, side, offset }) => ({
        kind: opening.kind,
        wall: side,
        offset: cm(offset),
        width: cm(opening.width),
        main: opening.main,
      })),
    })),
  };
}

export const inFeet = (unit: LengthUnit) => unit === "ft" || unit === "in";

/** 3.6068 is 11'10" in feet, and 3.61 m in metres. */
export function lengthText(metres: number, unit: LengthUnit): string {
  if (!inFeet(unit)) return `${metres.toFixed(2)} m`;
  const inches = Math.round(metres / 0.0254);
  return `${Math.floor(inches / 12)}'${inches % 12}"`;
}

/** What a person types: 12'6", 12 6, 12.5, 3.6, 3,6 m, 360 cm. Returns metres, or null. */
export function parseLength(text: string, unit: LengthUnit): number | null {
  const clean = text.trim().toLowerCase().replace(/[’′]/g, "'").replace(/[”″]|''/g, '"').replace(",", ".");
  const metric = /^(\d+(?:\.\d+)?)\s*(m|cm|mm)$/.exec(clean) ?? (inFeet(unit) ? null : /^(\d+(?:\.\d+)?)$/.exec(clean));
  let metres: number | null = null;
  if (metric) {
    metres = Number(metric[1]) * { m: 1, cm: 0.01, mm: 0.001 }[(metric[2] ?? "m") as "m" | "cm" | "mm"];
  } else {
    const feet = /^(\d+(?:\.\d+)?)\s*(?:'|ft)?(?:\s*-?\s*(\d+(?:\.\d+)?)\s*(?:"|in)?)?$/.exec(clean);
    // A plain number is feet only when the screen shows feet.
    if (feet && (inFeet(unit) || /['"]|ft/.test(clean)) && Number(feet[2] ?? 0) < 12) {
      metres = (Number(feet[1]) + Number(feet[2] ?? 0) / 12) * 0.3048;
    }
  }
  return metres !== null && metres >= 0.05 && metres <= 200 ? metres : null;
}
