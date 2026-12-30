import { toHome } from "../plan-to-home/plan-home.ts";
import { homeBounds, type Home } from "../plan-to-home/sample.ts";
import type { Unit } from "./facts.ts";

/**
 * The plan of a unit as a drawing, from the same rooms as its facts. Null: there is no plan yet.
 * ponytail: the first level only. No unit has two levels today.
 */
export function drawingOf({ no, levels, northDeg, floor }: Unit): Home | null {
  const level = levels.at(0);
  if (!level) return null;
  return toHome({ id: no, name: no }, {
    rooms: level.rooms.map(({ id, name, type, x, y, w, d }) => ({
      id, name, type, corners: [[x, y], [x + w, y], [x + w, y + d], [x, y + d]], printedSize: null, note: null,
    })),
    openings: level.openings.map(({ id, kind, x, y, width, main = false }) => ({ id, kind, x, y, width, main, note: null })),
    unit: "m", sizesKnown: true, wallBlocks: [], furniture: [], wallHeight: 2.7, northDeg, address: null, floors: null, unitFloor: floor,
  });
}

/** The drawing (`FloorPlan`) has this white edge on each side, in cm. */
const EDGE = 40;
const HIGHEST_REM = 24;

/** The width of each drawing in its column, so that 1 metre has the same length in all of them. */
export function sameScale(homes: (Home | null)[]): string[] {
  const sizes = homes.map((home) => {
    if (!home) return null;
    const { width, depth } = homeBounds(home);
    return { width: width + 2 * EDGE, depth: depth + 2 * EDGE };
  });
  const widest = Math.max(...sizes.map((size) => size?.width ?? 0));
  const deepest = Math.max(...sizes.map((size) => size?.depth ?? 0));
  return sizes.map((size) =>
    size ? `min(${((100 * size.width) / widest).toFixed(4)}%, ${((HIGHEST_REM * size.width) / deepest).toFixed(4)}rem)` : "",
  );
}
