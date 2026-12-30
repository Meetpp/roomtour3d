/** Where the furniture of the 3D view (F4-F8) stands in the walk, and which part of it stops a person. */

import { doorZones, footprint, hasWallBehind, solids, type Item } from "../F4-F8/fit.ts";
import { SIDES, type Level } from "../F4-F8/home.ts";
import { WALL_THICKNESS } from "./parts/three/geometry.ts";
import type { HomeDesign } from "../F4-F8/plan-design.ts";
import { wallLook } from "../F4-F8/looks.ts";
import type { Furnishing, Rect, Spot } from "./parts/three/walk.ts";

/** An item with its centre in the scene. */
export type PlacedItem = { item: Item; x: number; z: number; onWall: boolean; solids: Rect[]; atDoor: boolean };

/** The walk draws each wall inside its room, so an item against a wall moves in front of it. */
const FACE = WALL_THICKNESS + 0.02;

/** `width` and `depth` are the size of the walk model. Its middle is the zero point of the scene. */
export function placeInWalk(level: Level, items: Item[], { width, depth }: { width: number; depth: number }): PlacedItem[] {
  return items.flatMap((item) => {
    const room = level.rooms.find((r) => r.id === item.roomId);
    if (!room) return [];
    const foot = footprint(item);
    const inFront = (low: number, high: number, from: number, to: number) =>
      high - low > to - from - 2 * FACE ? 0 : Math.max(0, from + FACE - low) - Math.max(0, high - to + FACE);
    const dx = inFront(foot.x1, foot.x2, room.x, room.x + room.w) - width / 2;
    const dz = inFront(foot.y1, foot.y2, room.y, room.y + room.d) - depth / 2;
    const parts = solids(item);
    // A plan can draw an item in front of a door. It must not lock a person out of the room.
    const atDoor = doorZones(level, room).some((zone) =>
      parts.some((p) => p.x1 < zone.x2 && p.x2 > zone.x1 && p.y1 < zone.y2 && p.y2 > zone.y1));
    return [{
      item,
      x: item.x + dx,
      z: item.y + dz,
      onWall: hasWallBehind(level, room, item),
      atDoor,
      solids: parts.map((p) => ({ x1: p.x1 + dx, x2: p.x2 + dx, z1: p.y1 + dz, z2: p.y2 + dz })),
    }];
  });
}

/** What the walk must know about the furniture and the walls. */
export function furnishingOf(level: Level, design: HomeDesign, items: PlacedItem[], size: { width: number; depth: number }): Furnishing {
  const parts = (some: PlacedItem[]) => some.flatMap((one) => one.solids);
  return {
    solids: parts(items.filter((one) => !one.atDoor)),
    free: parts(items.filter((one) => one.atDoor)),
    tall: parts(items.filter((one) => one.item.h > 1.4)),
    designed: designedWalls(level, design, size),
  };
}

/** The middle of the wall with a design in each room, for a person who comes in. The key is the room of the walk. */
export function designedWalls(level: Level, { rooms, walls }: Pick<HomeDesign, "rooms" | "walls">, { width, depth }: { width: number; depth: number }) {
  const found = new Map<string, Spot>();
  for (const r of level.rooms) {
    const side = SIDES.find((s) => wallLook(r, s, rooms, walls).design !== "plain");
    // In a small room the wall is too close to look at.
    if (!side || r.balcony || r.w * r.d < 7) continue;
    found.set(r.id.slice(`${level.index}-`.length), {
      x: r.x + { top: r.w / 2, bottom: r.w / 2, left: 0, right: r.w }[side] - width / 2,
      z: r.y + { top: 0, bottom: r.d, left: r.d / 2, right: r.d / 2 }[side] - depth / 2,
    });
  }
  return found;
}
