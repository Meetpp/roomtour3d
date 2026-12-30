import type { Area } from "@/api";

// The real buildings and roads around a home, as shapes in the metres of the 3D view.
// The middle of the home is 0, x goes to the right of the plan and z goes to its lower side.

export type Spot = readonly [x: number, z: number];
export type NearBuilding = { ring: Spot[]; height: number };
export type NearRoad = { line: Spot[]; width: number; kind: "path" | "lane" | "street" };
export type Around = { buildings: NearBuilding[]; roads: NearRoad[] };

/** Metres. The map gives only the class of a road, so the width is an estimate. */
const WIDTH: Record<string, number> = { motorway: 15, trunk: 14, primary: 13, secondary: 11, tertiary: 9, minor: 6.5, service: 4.5, busway: 7 };
const PATHS = ["path", "track"];

/** Turns the map, so it fits a plan whose top points to `northDeg`. */
export function toAround({ buildings, roads }: Area, northDeg: number): Around {
  const a = (northDeg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const turn = ([east, north]: readonly [number, number]): Spot => [east * cos - north * sin, -(north * cos + east * sin)];
  return {
    buildings: buildings.map(({ points, height }) => {
      const ring = points.map(turn), [first, last] = [ring[0], ring[ring.length - 1]];
      if (first[0] === last[0] && first[1] === last[1]) ring.pop();
      return { ring, height };
    }).filter(({ ring }) => ring.length > 2),
    // A railway, a ferry or a road in building is not a road to drive on.
    roads: roads.flatMap(({ points, class: name }) => {
      const path = PATHS.includes(name), width = path ? 2 : WIDTH[name];
      return width ? [{ line: points.map(turn), width, kind: path ? "path" as const : width < 6 ? "lane" as const : "street" as const }] : [];
    }),
  };
}

const sides = (ring: readonly Spot[]) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]] as const);

export function isInside(ring: readonly Spot[], [x, z]: Spot) {
  let inside = false;
  for (const [a, b] of sides(ring)) if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  return inside;
}

/** The distance from a point to a line of the ground. */
export function toLine([x, z]: Spot, a: Spot, b: Spot) {
  const dx = b[0] - a[0], dz = b[1] - a[1], long = dx * dx + dz * dz;
  const t = long ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / long)) : 0;
  return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
}
export const toRing = (at: Spot, ring: readonly Spot[]) => isInside(ring, at) ? 0 : Math.min(...sides(ring).map(([a, b]) => toLine(at, a, b)));

/** Where the line from `a` to `b` goes through the line from `c` to `d`: 0 is at `a`, 1 is at `b`. */
function crossing(a: Spot, b: Spot, c: Spot, d: Spot) {
  const x = b[0] - a[0], z = b[1] - a[1], u = d[0] - c[0], v = d[1] - c[1], flat = x * v - z * u;
  if (!flat) return null;
  const t = ((c[0] - a[0]) * v - (c[1] - a[1]) * u) / flat, k = ((c[0] - a[0]) * z - (c[1] - a[1]) * x) / flat;
  return t >= 0 && t <= 1 && k >= 0 && k <= 1 ? t : null;
}

/** The two shapes share a part of the ground. */
export const overlaps = (one: readonly Spot[], two: readonly Spot[]) =>
  isInside(one, two[0]) || isInside(two, one[0]) || sides(one).some(([a, b]) => sides(two).some(([c, d]) => crossing(a, b, c, d) !== null));

type Point = { x: number; y: number; z: number };
/** A building stands between the camera and a point behind it. */
export const standsBetween = (ring: readonly Spot[], top: number, from: Point, to: Point) =>
  sides(ring).some(([a, b]) => {
    const t = crossing([from.x, from.z], [to.x, to.z], a, b);
    return t !== null && from.y + (to.y - from.y) * t < top;
  });
