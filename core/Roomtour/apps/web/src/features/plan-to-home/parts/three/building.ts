import type { PlanHome } from "@/api";
import type { Box, HomeModel } from "./geometry";

/** A tower of the plan reader can have 200 floors. */
const MOST_LEVELS = 201;

/**
 * How many levels the building has, with the ground floor. Level 0 is the ground floor.
 *
 * `floors` counts the ground floor. The API also accepts a home on floor 8 of 8, for a person
 * who counts only the floors above the ground, so the building then gets one more level.
 */
export function levelsOf(floors: number, unitFloor: number | null): number {
  return Math.min(MOST_LEVELS, Math.max(1, floors, (unitFloor ?? 0) + 1));
}

export const floorName = (level: number) => (level === 0 ? "Ground floor" : `Floor ${level}`);

/** The edge of the floor slab between two floors, so a person can count them. Metres. */
const JOINT = 0.18;
/** Square metres. */
const LARGEST_GAP = 15;
const RAILING = 1.05;

/** What a box is made of. Each screen gives it a colour. */
export type Look = "wall" | "slab" | "frame" | "glass" | "rail";
export type Part = { look: Look; boxes: Box[] };

/** One floor of the building, from the outline of the home. A balcony is a slab with a glass railing. */
export function floorParts(model: HomeModel, balconies: readonly string[]): Part[] {
  // A large gap is the open space between two towers, not a passage.
  const passages = model.gaps.filter(({ size }) => size[0] * size[2] < LARGEST_GAP);
  const rooms = model.rooms.filter((room) => !balconies.includes(room.id));
  const floors = [...rooms.map((room) => room.floor), ...passages];
  const open = model.rooms.filter((room) => balconies.includes(room.id)).map((room) => room.floor);
  const layer = (from: Box[], bottom: number, top: number, grow = 0) =>
    from.map(({ position, size }): Box => ({
      position: [position[0], (bottom + top) / 2, position[2]],
      size: [size[0] + grow, top - bottom, size[2] + grow],
    }));
  /** The four sides of a balcony. */
  const around = (bottom: number, top: number, thick: number) =>
    open.flatMap(({ position: [x, , z], size: [w, , d] }): Box[] => {
      const y = (bottom + top) / 2, high = top - bottom;
      return [-1, 1].flatMap((side): Box[] => [
        { position: [x, y, z + (side * (d - thick)) / 2], size: [w, high, thick] },
        { position: [x + (side * (w - thick)) / 2, y, z], size: [thick, high, d] },
      ]);
    });
  // The glass stands a little out of the wall. Glass between two rooms stays hidden inside.
  const panes = model.rooms.flatMap((room) => room.panes.filter((pane) => pane.kind === "window").map((pane) => pane.box));
  const pane = (deep: number, change: number, bar = false) =>
    panes.map(({ position, size }): Box => {
      const flat = size[0] >= size[2], wide = bar ? 0.06 : Math.max(0.05, Math.max(size[0], size[2]) + change), high = size[1] + change;
      return { position, size: flat ? [wide, high, deep] : [deep, high, wide] };
    });
  return [
    { look: "wall", boxes: layer(floors, 0, model.height - JOINT) },
    { look: "slab", boxes: [...layer(floors, model.height - JOINT, model.height, 0.06), ...layer(open, 0, JOINT)] },
    { look: "frame", boxes: [...pane(0.2, 0.06), ...pane(0.27, 0, true)] },
    { look: "glass", boxes: [...pane(0.24, -0.06), ...around(JOINT, RAILING, 0.03)] },
    { look: "rail", boxes: around(RAILING, RAILING + 0.06, 0.06) },
  ];
}

/** The box around one floor, and its edges. It marks the floor of this home. */
export function markBoxes({ width, depth, height }: HomeModel): { band: Box[]; edges: Box[] } {
  const w = width + 0.5, d = depth + 0.5, thick = 0.14;
  return {
    band: [{ position: [0, height / 2, 0], size: [w, height, d] }],
    edges: [0, height].flatMap((y) => [-1, 1].flatMap((side): Box[] => [
      { position: [0, y, (side * d) / 2], size: [w + thick, thick, thick] },
      { position: [(side * w) / 2, y, 0], size: [thick, thick, d + thick] },
    ])),
  };
}

export type SunPoint = { azimuth: number; altitude: number };

/** The direction to the sun in a scene. `northDeg` is the compass direction of the top of the plan. */
export function toSun({ azimuth, altitude }: SunPoint, northDeg = 0): [number, number, number] {
  const a = ((azimuth - northDeg) * Math.PI) / 180, h = (altitude * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)];
}

/** How bright the sun and the sky are, from 0 to 1. */
export function lightOf({ altitude }: SunPoint) {
  const up = Math.sin((altitude * Math.PI) / 180);
  return { sun: up > 0 ? Math.min(1, up * 4 + 0.15) : 0, sky: Math.min(1, Math.max(0, up * 6 + 0.1)), low: 1 - Math.min(1, Math.max(0, up * 2)) };
}

/** Square metres. A balcony of a flat is smaller, and it repeats on each floor. */
export const TERRACE = 15;

/** An open terrace lies on one floor only. In a stack of floors it would fill the space between two towers. */
export function withoutTerraces(home: PlanHome): PlanHome {
  const rooms = home.rooms.filter(({ type, corners }) => {
    const twice = corners.reduce((sum, [x, y], i) => {
      const [nextX, nextY] = corners[(i + 1) % corners.length];
      return sum + x * nextY - nextX * y;
    }, 0);
    return type !== "balcony" || Math.abs(twice) / 2 < TERRACE;
  });
  return rooms.length ? { ...home, rooms } : home;
}
