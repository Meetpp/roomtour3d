import { BoxGeometry, type BufferGeometry, CylinderGeometry } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HOUSE, LEVELS, type PlanLevel, type PlanOpening, type PlanRoom } from "../house-plan";
import { furnish, PLANTS } from "./furniture";

/** Each surface of the scene. materials.ts gives every one its material. */
export type Surface =
  | "plaster" | "render" | "stone" | "wood" | "slab" | "metal" | "glass" | "lamp"
  | "linen" | "olive" | "walnut" | "ceramic" | "cabinet" | "rug"
  | "oak" | "tile" | "fabric" | "deck" | "paving" | "water" | "asphalt" | "marking" | "far" | "farLight";

export type Batch = Partial<Record<Surface, BufferGeometry>>;

/** Collects boxes and joins them to one mesh per surface, so the house is a few draw calls. */
export class Builder {
  private parts: Partial<Record<Surface, BufferGeometry[]>> = {};

  private x = 0;
  private z = 0;
  private quarter = 0;

  constructor(private base = 0) {}

  /** Draws `piece` around this point, turned by quarters. 0 looks to the street, 1 to the right. */
  at(x: number, z: number, quarter: number, piece: () => void) {
    [this.x, this.z, this.quarter] = [x, z, quarter];
    piece();
    [this.x, this.z, this.quarter] = [0, 0, 0];
  }

  private turn(x: number, z: number): [number, number] {
    const [a, b] = [[x, z], [z, -x], [-x, -z], [-z, x]][this.quarter];
    return [a + this.x, b + this.z];
  }

  private corners(x0: number, x1: number, z0: number, z1: number) {
    const [[ax, az], [bx, bz]] = [this.turn(x0, z0), this.turn(x1, z1)];
    return { x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) };
  }

  private add(surface: Surface, shape: BufferGeometry, x: number, y: number, z: number) {
    const geometry = shape.index ? shape.toNonIndexed() : shape;
    geometry.translate(x, y + this.base, z);
    // Texture coordinates in metres, so a plank has the same size on every wall.
    const { position, normal, uv } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const [px, py, pz] = [position.getX(i), position.getY(i), position.getZ(i)];
      if (Math.abs(normal.getX(i)) > 0.6) uv.setXY(i, pz, py);
      else if (Math.abs(normal.getY(i)) > 0.6) uv.setXY(i, px, pz);
      else uv.setXY(i, px, py);
    }
    (this.parts[surface] ??= []).push(geometry);
  }

  /** From one corner to the other, in metres. */
  box(surface: Surface, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    const c = this.corners(x0, x1, z0, z1);
    this.add(surface, new BoxGeometry(c.x1 - c.x0, y1 - y0, c.z1 - c.z0), (c.x0 + c.x1) / 2, (y0 + y1) / 2, (c.z0 + c.z1) / 2);
  }

  /** The same, with round edges. */
  soft(surface: Surface, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, radius = 0.05) {
    const c = this.corners(x0, x1, z0, z1);
    this.add(surface, new RoundedBoxGeometry(c.x1 - c.x0, y1 - y0, c.z1 - c.z0, 2, radius), (c.x0 + c.x1) / 2, (y0 + y1) / 2, (c.z0 + c.z1) / 2);
  }

  round(surface: Surface, x: number, z: number, y0: number, y1: number, bottom: number, top = bottom) {
    const [cx, cz] = this.turn(x, z);
    this.add(surface, new CylinderGeometry(top, bottom, y1 - y0, 24), cx, (y0 + y1) / 2, cz);
  }

  finish(): Batch {
    const out: Batch = {};
    for (const [surface, list] of Object.entries(this.parts)) {
      out[surface as Surface] = mergeGeometries(list);
      list.forEach((geometry) => geometry.dispose());
    }
    return out;
  }
}

const OUTER = 0.18;
const INNER = 0.1;
const PARTITION = 0.12;
const HALF_W = HOUSE.width / 2;
const HALF_D = HOUSE.depth / 2;

/** Bottom and top of an opening, above the floor. */
function heights(o: PlanOpening): [number, number] {
  if (o.id === "kitchen-w") return [1.05, 2.6];
  if (o.kind === "door") return [0, o.id === "main" ? 2.6 : 2.2];
  if (o.kind === "passage") return [0, 2.6];
  if (o.width < 1) return [1.5, 2.4];
  return o.width >= 2.4 ? [0.06, 2.75] : [0.75, 2.6];
}

type Line = { horizontal: boolean; at: number; runs: { from: number; to: number; room: PlanRoom }[] };

/** Every wall line of a floor. Two rooms that share a wall share one line. */
function wallLines(level: PlanLevel): Line[] {
  const lines = new Map<string, Line>();
  const add = (horizontal: boolean, at: number, from: number, to: number, room: PlanRoom) => {
    const key = `${horizontal}|${at.toFixed(2)}`;
    const line = lines.get(key) ?? { horizontal, at, runs: [] };
    line.runs.push({ from, to, room });
    lines.set(key, line);
  };
  for (const r of level.rooms) {
    add(true, r.y, r.x, r.x + r.w, r);
    add(true, r.y + r.d, r.x, r.x + r.w, r);
    add(false, r.x, r.y, r.y + r.d, r);
    add(false, r.x + r.w, r.y, r.y + r.d, r);
  }
  return [...lines.values()];
}

/** The outside finish: stone below, white render above, and one timber bay over the bedroom. */
const cladding = (level: number, room: PlanRoom): Surface =>
  level === 0 ? "stone" : room.id === "bed3" ? "wood" : "render";

/** The ceilings of a floor. They belong to the slab above, so the rooms are open while the house is built. */
function ceilings(b: Builder, index: number) {
  const base = index * HOUSE.storey;
  for (const r of LEVELS[index].rooms) {
    if (r.id === "stairs") continue;
    const [x, z] = [r.x - HALF_W, r.y - HALF_D];
    b.box("plaster", x, x + r.w, base + 2.975, base + 2.995, z, z + r.d);
    // A slim pendant in the middle of the room.
    if (r.w * r.d > 8) {
      const [cx, cz] = [x + r.w / 2, z + r.d / 2];
      b.box("metal", cx - 0.01, cx + 0.01, base + 2.35, base + 3, cz - 0.01, cz + 0.01);
      b.box("lamp", cx - 0.45, cx + 0.45, base + 2.28, base + 2.35, cz - 0.05, cz + 0.05);
    }
  }
}

export function buildLevel(index: number): Batch {
  const level = LEVELS[index];
  const base = index * HOUSE.storey;
  const b = new Builder(base);

  for (const line of wallLines(level)) {
    const { horizontal, at } = line;
    const length = horizontal ? HOUSE.width : HOUSE.depth;
    const end = horizontal ? HOUSE.depth : HOUSE.width;
    const outside = at === 0 ? -1 : at === end ? 1 : 0;
    const halfAlong = horizontal ? HALF_W : HALF_D;
    const halfAcross = horizontal ? HALF_D : HALF_W;

    /** A box along this wall. `a` and `z` go along it, `near` and `far` across it. */
    const put = (s: Surface, a: number, z: number, y0: number, y1: number, near: number, far: number) => {
      const along: [number, number] = [a - halfAlong, z - halfAlong];
      const across: [number, number] = [at - halfAcross + Math.min(near, far), at - halfAcross + Math.max(near, far)];
      const [x, d] = horizontal ? [along, across] : [across, along];
      b.box(s, x[0], x[1], y0, y1, d[0], d[1]);
    };

    const wall = (room: PlanRoom, a: number, z: number, y0: number, y1: number) => {
      if (z - a < 0.001) return;
      if (!outside) return put("plaster", a, z, y0, y1, -PARTITION / 2, PARTITION / 2);
      put("plaster", a, z, y0, y1, -INNER * outside, 0);
      // The street and garden walls turn the corner, so no gap is left there.
      const from = horizontal && a === 0 ? -OUTER : a;
      const to = horizontal && z === length ? length + OUTER : z;
      put(cladding(index, room), from, to, y0, y1, 0, OUTER * outside);
    };

    const cuts = [...new Set(line.runs.flatMap((r) => [r.from, r.to]))].sort((p, q) => p - q);
    for (let i = 0; i < cuts.length - 1; i++) {
      const [from, to] = [cuts[i], cuts[i + 1]];
      const room = line.runs.find((r) => r.from <= from && r.to >= to)?.room;
      if (!room) continue;

      const openings = level.openings
        .map((o) => ({ o, mid: horizontal ? o.x : o.y, on: horizontal ? o.y : o.x }))
        .filter(({ mid, on }) => Math.abs(on - at) < 0.01 && mid > from && mid < to)
        .sort((p, q) => p.mid - q.mid);

      let cursor = from;
      for (const { o, mid } of openings) {
        const [a, z] = [mid - o.width / 2, mid + o.width / 2];
        const [low, high] = heights(o);
        wall(room, cursor, a, 0, HOUSE.ceiling);
        if (low > 0) wall(room, a, z, 0, low);
        wall(room, a, z, high, HOUSE.ceiling);
        cursor = z;

        if (o.kind === "window") {
          const [near, far] = [0.02 * outside, 0.1 * outside];
          const bar = 0.05;
          put("metal", a, z, low, low + bar, near, far);
          put("metal", a, z, high - bar, high, near, far);
          const panels = Math.max(1, Math.round(o.width / 1.35));
          for (let p = 0; p <= panels; p++) {
            const x = a + ((o.width - bar) * p) / panels;
            put("metal", x, x + bar, low, high, near, far);
          }
          put("glass", a, z, low, high, 0.05 * outside, 0.07 * outside);
          // Curtains, pulled to the sides of the large windows.
          if (o.width > 1.5 && o.id !== "kitchen-w") {
            const folds = 5;
            for (let f = 0; f < folds; f++) {
              const depth = f % 2 ? 0.16 : 0.2;
              const x = f * 0.075;
              put("fabric", a + x, a + x + 0.075, 0.04, 2.85, -depth * outside, -(depth + 0.05) * outside);
              put("fabric", z - x - 0.075, z - x, 0.04, 2.85, -depth * outside, -(depth + 0.05) * outside);
            }
          }
        }
      }
      wall(room, cursor, to, 0, HOUSE.ceiling);
    }
  }

  const wet = new Set(["toilet", "bath", "kitchen"]);
  for (const r of level.rooms) {
    if (index === 1 && r.id === "stairs") continue;
    const [x, z] = [r.x - HALF_W, r.y - HALF_D];
    b.box(wet.has(r.id) ? "tile" : "oak", x, x + r.w, 0, 0.03, z, z + r.d);
  }

  if (index === 0) {
    const steps = 16;
    for (let s = 0; s < steps; s++) {
      const x = 2.1 + (s * 3.8) / steps;
      const top = ((s + 1) * HOUSE.storey) / steps;
      b.box("oak", x, x + 3.8 / steps, top - 0.06, top, -2.0, -1.06);
    }
    // Wall lights beside the front door and the bedroom.
    b.box("lamp", 0.72, 0.78, 1.5, 2.1, 5.19, 5.24);
    b.box("lamp", 5.7, 5.76, 1.5, 2.1, 5.19, 5.24);
  }

  furnish(b, index);
  for (const [x, z, floor] of PLANTS) {
    if (floor !== index) continue;
    b.round("ceramic", x, z, 0.03, 0.38, 0.13, 0.18);
    b.round("walnut", x, z, 0.38, 0.75, 0.018);
  }
  return b.finish();
}

/** The front door, from its hinge. house.tsx turns it. */
export function buildDoor(): Batch {
  const b = new Builder();
  b.box("wood", 0, 1.1, 0, 2.6, -0.035, 0.035);
  b.box("metal", 0.92, 0.96, 0.7, 1.9, 0.06, 0.1);
  b.box("metal", 0.92, 0.96, 0.7, 1.9, -0.1, -0.06);
  return b.finish();
}

/** The slab over the ground floor, with the stair opening, and the balcony on it. */
export function buildMiddle(): Batch {
  const b = new Builder();
  const [y0, y1] = [HOUSE.ceiling, HOUSE.storey];
  ceilings(b, 0);
  b.box("slab", -6.22, 6.22, y0, y1, -5.22, -2.8);
  b.box("slab", -6.22, 2, y0, y1, -2.8, -1);
  b.box("slab", -6.22, 6.22, y0, y1, -1, 5.22);
  // The balcony, which also covers the front door.
  b.box("slab", -6.22, 2.9, y0, y1, 5.22, 6.9);
  b.box("deck", -6.05, 2.75, y1, y1 + 0.03, 5.2, 6.8);
  b.box("lamp", -5.9, 2.6, y0 - 0.015, y0, 6.55, 6.6);
  b.box("glass", -6.0, 2.7, y1 + 0.05, y1 + 1.05, 6.72, 6.74);
  b.box("glass", 2.7, 2.72, y1 + 0.05, y1 + 1.05, 5.2, 6.72);
  b.box("metal", -6.0, 2.74, y1 + 1.05, y1 + 1.09, 6.7, 6.76);
  b.box("metal", 2.69, 2.75, y1 + 1.05, y1 + 1.09, 5.2, 6.72);
  return b.finish();
}

export function buildRoof(): Batch {
  const b = new Builder();
  const y = HOUSE.storey + HOUSE.ceiling;
  ceilings(b, 1);
  b.box("slab", -6.22, 6.22, y, y + 0.28, -5.22, 5.22);
  // A deep edge over the balcony and a side wall, so the front reads as one frame.
  b.box("slab", -6.22, 2.0, y, y + 0.28, 5.22, 6.9);
  b.box("slab", -6.22, -6.0, HOUSE.storey, y, 5.18, 6.9);
  b.box("slab", 1.78, 2.0, HOUSE.storey, y, 5.18, 6.9);
  b.box("wood", -5.98, 1.76, y - 0.03, y, 5.2, 6.8);
  b.box("lamp", -5.9, 1.7, y - 0.045, y - 0.03, 6.5, 6.55);
  // Edge, plant box and roof lights.
  b.box("slab", -6.22, 6.22, y + 0.28, y + 0.5, 5.02, 5.22);
  b.box("slab", -6.22, 6.22, y + 0.28, y + 0.5, -5.22, -5.02);
  b.box("slab", -6.22, -6.02, y + 0.28, y + 0.5, -5.02, 5.02);
  b.box("slab", 6.02, 6.22, y + 0.28, y + 0.5, -5.02, 5.02);
  b.box("metal", 2.2, 5.2, y + 0.28, y + 0.95, -3.2, -1.4);
  b.box("glass", -4, -1.6, y + 0.28, y + 0.42, -3, -1.4);
  // Solar panels.
  for (let i = 0; i < 4; i++) b.box("metal", -4.6 + i * 1.5, -3.2 + i * 1.5, y + 0.4, y + 0.44, 1, 3.2);
  return b.finish();
}

/** The carport, and the timber roof over the terrace. */
export function buildCanopies(): Batch {
  const b = new Builder();
  const ground = -0.3;
  b.box("slab", 6.22, 11.6, 2.72, 2.95, -3.2, 5.4);
  b.box("stone", 11.3, 11.6, ground, 2.72, -3.2, 2.4);
  b.box("metal", 11.4, 11.5, ground, 2.72, 5.1, 5.2);
  b.box("metal", 6.5, 6.6, ground, 2.72, 5.1, 5.2);
  for (let x = 6.4; x < 11.2; x += 0.16) b.box("wood", x, x + 0.08, ground, 2.72, -3.15, -3.05);
  b.box("lamp", 6.6, 11.2, 2.705, 2.72, 4.9, 4.95);
  for (const x of [-11.2, -6.6]) for (const z of [-3.1, 4.6]) b.box("metal", x, x + 0.1, 0, 2.75, z, z + 0.1);
  b.box("metal", -11.2, -11.1, 2.65, 2.8, -3.1, 4.7);
  b.box("metal", -6.6, -6.5, 2.65, 2.8, -3.1, 4.7);
  for (let z = -3; z < 4.6; z += 0.42) b.box("wood", -11.5, -6.25, 2.8, 2.98, z, z + 0.07);
  return b.finish();
}

/** Terrace, pool, paths, street and the neighbours. */
export function buildSite(): Batch {
  const b = new Builder();
  const ground = -0.3;

  b.box("slab", -6.3, 6.3, ground, 0, -5.3, 5.3);

  // Driveway.
  b.box("paving", 6.4, 11.6, ground, ground + 0.06, -3.2, 21.4);
  b.box("marking", 6.7, 6.78, ground + 0.06, ground + 0.065, -2.6, 4.6);
  b.box("marking", 11.0, 11.08, ground + 0.06, ground + 0.065, -2.6, 4.6);

  // Front step and the path to the street.
  b.box("paving", 0.5, 3.2, ground, -0.02, 5.2, 7.2);
  b.box("paving", 0.7, 3.0, ground, ground + 0.14, 7.2, 7.7);
  for (let z = 7.9; z < 21; z += 1.05) b.box("paving", 0.95, 2.75, ground, ground + 0.05, z, z + 0.9);

  // Living room terrace.
  b.box("deck", -11.4, -6.18, ground, -0.03, -3.4, 7.2);
  b.box("deck", -6.18, 0.5, ground, -0.03, 5.2, 7.2);

  // Pool. The water lies a little below its stone edge.
  const [px0, px1, pz0, pz1] = [-11, -0.6, 8.2, 11.8];
  b.box("paving", px0 - 0.4, px1 + 0.4, ground, ground + 0.1, pz0 - 0.4, pz0);
  b.box("paving", px0 - 0.4, px1 + 0.4, ground, ground + 0.1, pz1, pz1 + 0.4);
  b.box("paving", px0 - 0.4, px0, ground, ground + 0.1, pz0, pz1);
  b.box("paving", px1, px1 + 0.4, ground, ground + 0.1, pz0, pz1);
  b.box("water", px0, px1, ground, ground + 0.05, pz0, pz1);
  b.box("lamp", px0, px1, ground + 0.06, ground + 0.075, pz0, pz0 + 0.03);

  // Path lights.
  for (let z = 8.4; z < 20; z += 2.8) {
    b.box("metal", 3.15, 3.23, ground, ground + 0.55, z, z + 0.08);
    b.box("lamp", 3.14, 3.24, ground + 0.5, ground + 0.56, z - 0.01, z + 0.09);
  }

  // Street wall, pavement and road.
  b.box("stone", -19, 0.4, ground, ground + 0.7, 21.2, 21.45);
  b.box("stone", 3.3, 6.2, ground, ground + 0.7, 21.2, 21.45);
  b.box("stone", 11.8, 19, ground, ground + 0.7, 21.2, 21.45);
  b.box("slab", -90, 90, ground - 0.05, ground + 0.02, 21.9, 23.8);
  b.box("asphalt", -90, 90, ground - 0.1, ground + 0.01, 23.8, 31);
  for (let x = -88; x < 88; x += 5) b.box("marking", x, x + 2.4, ground + 0.01, ground + 0.015, 27.3, 27.45);
  b.box("slab", -90, 90, ground - 0.05, ground + 0.02, 31, 32.6);

  // Neighbours: plain volumes, so that nobody takes them for the product.
  const homes: [number, number, number, number, number][] = [
    [-34, -4, 12, 11, 5.6], [-55, -2, 13, 10, 3.2], [32, -5, 13, 11, 6], [54, -3, 12, 10, 3.4],
    [-24, -36, 14, 10, 6.2], [2, -40, 13, 10, 3.6], [26, -37, 13, 11, 6.4],
    [-38, 43, 14, 10, 3.4], [-12, 45, 13, 10, 6.2], [14, 44, 13, 10, 3.6], [40, 44, 14, 11, 6.2],
  ];
  homes.forEach(([x, z, w, d, h], n) => {
    b.box("far", x - w / 2, x + w / 2, ground, h, z - d / 2, z + d / 2);
    b.box("far", x - w / 2 - 0.5, x + w / 2 + 0.5, h, h + 0.3, z - d / 2 - 0.5, z + d / 2 + 0.5);
    // Windows look at the middle of the scene.
    const face = z > 20 ? z - d / 2 - 0.03 : z + d / 2;
    for (let i = 0; i < 3; i++) {
      if ((n + i) % 3 === 0) continue;
      const wx = x - w / 2 + 1.4 + i * 3.8;
      const wy = h > 4 && i % 2 ? 3.6 : 0.6;
      b.box("farLight", wx, wx + 1.8, wy, wy + 1.5, face, face + 0.03);
    }
  });
  return b.finish();
}
