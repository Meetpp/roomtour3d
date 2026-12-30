import { solids, type Item } from "../F4-F8/fit.ts";
import type { Room } from "../F4-F8/home.ts";

/** A point of the plan, in metres. */
export type Point = [x: number, y: number];

/** Furniture above this height hides the room, about the height of the eyes. */
const HIGH = 1.35;
/** The space between the camera and the furniture. */
const SPACE = 0.25;

/** The camera of the 3D view in a room: the height of the eyes, and half of the picture to the side and up. */
const EYE = 1.35;
const HALF_WIDE = (40 * Math.PI) / 180;
const HALF_HIGH = Math.tan((33 * Math.PI) / 180);
/** A picture where the furniture fills less than this part shows almost only walls. */
const EMPTY = 0.04;
/** More than this is a cupboard just in front of the camera. It is not a better picture. */
const FULL = 0.4;

type View = { from: Point; to: Point };
/** `clear`: a shower is glass, so a picture of it shows only the wall behind it. */
type Solid = { x1: number; x2: number; y1: number; y2: number; h: number; clear: boolean };

/** Where the camera stands for the 4 pictures of a room with this furniture, and where it looks to. */
export function positionsIn(room: Room, items: Item[]): View[] {
  const furniture: Solid[] = items
    .filter(({ roomId }) => roomId === room.id)
    .flatMap((item) => solids(item).map((box) => ({ ...box, h: item.h, clear: item.type === "shower" })));
  const toShow = furniture.filter((f) => !f.clear);
  const taken = (x: number, y: number, tall: boolean) =>
    furniture.some((f) => (f.h > HIGH || !tall)
      && x > f.x1 - SPACE && x < f.x2 + SPACE && y > f.y1 - SPACE && y < f.y2 + SPACE);
  const stand = (view: View): View => ({ from: placeToStand(view, taken), to: view.to });
  const filled = (view: View) => Math.min(FULL, toShow.reduce((sum, one) => sum + partOf(view, one), 0));

  const views = corners(room).map(stand);
  // From a corner beside the furniture, the picture shows only the empty walls. Then stand
  // somewhere else: in a corner or at the middle of a wall, and look at a piece of furniture.
  const others = [...corners(room), ...middles(room)]
    .flatMap((view) => [view, ...toShow.map((f): View => ({ from: view.from, to: [(f.x1 + f.x2) / 2, (f.y1 + f.y2) / 2] }))])
    .map(stand)
    .map((view) => ({ view, filled: filled(view) }))
    .filter((one) => one.filled >= EMPTY)
    .sort((a, b) => b.filled - a.filled);
  const chosen = views.map((view) => (filled(view) >= EMPTY ? view : null));
  return chosen.map((good, index) => {
    if (good) return good;
    const next = others.find(({ view }) => !chosen.some((one) => one && isAlmost(one, view)));
    return (chosen[index] = next?.view ?? views[index]);
  });
}

const angleOf = ({ from, to }: View) => Math.atan2(to[1] - from[1], to[0] - from[0]);
/** The angle from one direction to a different one, from -180 to 180 degrees. */
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Two pictures from almost the same place, to almost the same side. */
const isAlmost = (a: View, b: View) =>
  Math.hypot(a.from[0] - b.from[0], a.from[1] - b.from[1]) < 0.5 && Math.abs(turnTo(angleOf(a), angleOf(b))) < 0.4;

/** The part of the picture that this furniture fills, from 0 to 1. Other furniture in front of it does not count. */
function partOf(view: View, { x1, x2, y1, y2, h }: Solid): number {
  const [x, y] = view.from;
  const turns = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]].map(([a, b]) => turnTo(angleOf(view), Math.atan2(b - y, a - x)));
  const left = Math.min(...turns), right = Math.max(...turns);
  // It is behind the camera.
  if (right - left > Math.PI) return 0;
  const wide = Math.min(right, HALF_WIDE) - Math.max(left, -HALF_WIDE);
  const away = Math.hypot((x1 + x2) / 2 - x, (y1 + y2) / 2 - y);
  // Low furniture near the camera is below the picture.
  const high = h - Math.max(0, EYE - away * HALF_HIGH);
  if (wide <= 0 || high <= 0) return 0;
  return (wide / (2 * HALF_WIDE)) * Math.min(1, high / (2 * away * HALF_HIGH));
}

/** At the middle of each wall, and it looks straight across the room. */
function middles({ x, y, w, d }: Room): View[] {
  const dx = w / 2 - Math.min(0.45, w / 5), dy = d / 2 - Math.min(0.45, d / 5);
  const at = (a: number, b: number): Point => [x + w / 2 + a * dx, y + d / 2 + b * dy];
  return [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([a, b]) => ({ from: at(a, b), to: at(-a, -b) }));
}

/** The 4 positions in a room of the plan: each corner, and it looks through the middle to the other one. */
export function corners({ x, y, w, d }: { x: number; y: number; w: number; d: number }): { from: Point; to: Point }[] {
  // Far enough from the walls to stand, also in a very small room.
  const dx = w / 2 - Math.min(0.45, w / 5);
  const dy = d / 2 - Math.min(0.45, d / 5);
  const at = (a: number, b: number): Point => [x + w / 2 + a * dx, y + d / 2 + b * dy];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ from: at(a, b), to: at(-a, -b) }));
}

/** Steps from a corner to the other one, as parts of the length and of the width. The small ones are first. */
const PARTS = [0, 0.1, 0.2, 0.3, 0.4];
const STEPS = PARTS.flatMap((a) => PARTS.map((b) => [a, b])).sort((p, q) => p[0] + p[1] - q[0] - q[1]);

/**
 * The first place near a corner where the camera does not stand in the furniture, and where no
 * cupboard fills the picture. `taken` tells if furniture is there. With `tall`, only high furniture counts.
 */
export function placeToStand(
  { from, to }: { from: Point; to: Point },
  taken: (x: number, y: number, tall: boolean) => boolean,
): Point {
  const free = STEPS.map(([a, b]): Point => [from[0] + a * (to[0] - from[0]), from[1] + b * (to[1] - from[1])])
    .filter(([x, y]) => !taken(x, y, false));
  const clear = free.find(([x, y]) => {
    const ahead = Math.atan2(to[1] - y, to[0] - x);
    // In front of the camera, and to the left and the right of that.
    return [-0.6, 0, 0.6].every((turn) => !taken(x + 0.8 * Math.cos(ahead + turn), y + 0.8 * Math.sin(ahead + turn), true));
  });
  return clear ?? free.at(0) ?? from;
}
