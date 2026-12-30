import { Group } from "three";
import type { Opening, Face, Home, Level } from "./home.ts";
import { homeCentre, wallPieces } from "./home.ts";
import type { Kit } from "./kit.ts";
import { Boxes, streetLamp, windowGlass, WINDOWS } from "./outdoors.ts";
import { OPEN_AIR } from "./materials.ts";
import { DOOR_TOP, sillOf, topOf } from "./walls.ts";

// The full building from the street: all floors, the windows of each floor, and the roof.
// It has no rooms, so a building with 20 floors is as quick as a home.

export type Storey = { level: Level; /** The height of its floor. */ y: number; /** The floor of this home in a building of flats. */ here: boolean };
export type Building = { storeys: Storey[]; /** The height of the ground, and of the top of the roof. */ bottom: number; top: number; across: number };

const WALL = 0.2;
const BAND = 0.24;
const PARAPET = 0.8;
const RAILING = 1.05;
/** The stone at the foot of the walls. */
const PLINTH = 0.55;
/** How far the ground floor stands above the land. */
const STEP = 0.2;

/** The home itself stays at height 0, so a flat on floor 4 has four floors below 0. With null, no floor is marked. */
export function buildingOf(home: Home, levels: Level[], unitFloor: number | null, storey: number): Building {
  const c = homeCentre(levels[0]), flat = home.kind === "flat";
  // Floor 0 is the ground floor, and a home can be on floor 8 of 8.
  const count = flat ? Math.max(home.floors, (unitFloor ?? 0) + 1) : levels.length, first = flat && unitFloor ? -unitFloor : 0;
  const storeys = Array.from({ length: count }, (_, i) => ({ level: flat ? levels[0] : levels[i], y: (first + i) * storey, here: flat && count > 1 && i === unitFloor }));
  return { storeys, bottom: first * storey - STEP, top: (first + count) * storey + PARAPET, across: Math.hypot(c.w, c.d) };
}

export function facade(kit: Kit, home: Home, { storeys, bottom }: Building, paint?: string | null) {
  const group = new Group(), storey = home.ceiling + 0.2, tall = storeys.length > 3;
  // A block of flats is brick. A house is painted plaster on a foot of stone.
  const wall = paint ? kit.surface("plaster", 0.9, paint) : tall ? kit.surface("oldBrick", 0.92) : kit.surface("plaster", 0.9, kit.c.wall);
  const stone = kit.surface("stoneWall", 0.92), band = kit.surface("plaster", 0.85, OPEN_AIR.trim), roof = kit.concrete();
  const dark = kit.black(), here = kit.paint(kit.c.selected, 0.5), wood = kit.wood(tall ? "walnut" : "oak"), clear = kit.glass(), steel = kit.steel();

  const draw = (boxes: Boxes, { level, y }: Storey, index: number) => {
    const c = homeCentre(level), last = index === storeys.length - 1, ground = index === 0;
    for (const r of level.rooms) {
      const x = r.x + r.w / 2 - c.x, z = r.y + r.d / 2 - c.y, out = r.balcony ? 0.02 : 0.32;
      if (ground) boxes.add(stone, x, y - 0.1, z, r.w + out, BAND, r.d + out);
      if (!last || r.balcony) continue;
      boxes.add(band, x, y + storey - 0.08, z, r.w + 0.36, BAND, r.d + 0.36);
      boxes.add(roof, x, y + storey + 0.06, z, r.w, 0.06, r.d);
    }
    for (const { horizontal, at, from, to, a, b, face } of outerPieces(level)) {
      const railing = face.room.balcony && !(a && b);
      const put = (look: typeof dark, start: number, end: number, low: number, high: number, thick = WALL, away = 0, fit = false) => {
        const mid = (start + end) / 2, place = at + away, h = high - low, up = y + (low + high) / 2;
        if (horizontal) boxes.add(look, mid - c.x, up, place - c.y, end - start, h, thick, fit);
        else boxes.add(look, place - c.x, up, mid - c.y, thick, h, end - start, fit);
      };
      // The end goes over the corner.
      const start = from - WALL / 2, end = to + WALL / 2;
      // The side that looks away from the rooms.
      const out = a && !a.room.balcony ? 1 : -1;
      if (railing) {
        put(clear, from, to, 0.12, RAILING, 0.02);
        put(steel, from, to, RAILING, RAILING + 0.05, 0.06);
        for (let p = from; p <= to + 0.01; p += Math.max(0.9, to - from) / Math.max(1, Math.round((to - from) / 1.2))) put(steel, p - 0.02, p + 0.02, 0.1, RAILING, 0.04);
        continue;
      }
      if (last) {
        put(wall, start, end, storey, storey + PARAPET - 0.08);
        put(band, start - 0.04, end + 0.04, storey + PARAPET - 0.08, storey + PARAPET, WALL + 0.1);
      }
      const holes = outerHoles(home, level, { horizontal, at, from, to }, face), entrance = holes.some((o) => o.main);
      let cursor = start;
      const solid = (p: number, q: number, low: number, high: number) => {
        put(wall, p, q, low, high);
        // Stone at the foot of the house, and on the full ground floor of a tower.
        // Boards of wood around the door of a house.
        if (ground && !tall && entrance) {
          put(wood, p, q, low, Math.min(high, storey - 0.15), WALL + 0.05);
          for (let x = Math.ceil(p / 0.16) * 0.16; x < q; x += 0.16) put(dark, x - 0.006, x + 0.006, low, Math.min(high, storey - 0.15), WALL + 0.056);
        } else if (ground) put(stone, p, q, low, Math.min(high, tall ? storey - 0.25 : PLINTH), WALL + 0.07);
      };
      for (const [n, o] of holes.entries()) {
        const middle = horizontal ? o.x : o.y, p = middle - o.width / 2, q = middle + o.width / 2, sill = sillOf(o), high = Math.min(topOf(o), storey - 0.3);
        solid(cursor, p, 0, storey);
        solid(p, q, 0, sill);
        solid(p, q, high, storey);
        cursor = q;
        if (o.kind === "passage") continue;
        const door = o.kind === "door" && o.width < 1.6;
        // The glass lies back in the wall, so the wall makes a shadow on it.
        const kind = Math.abs(Math.round(middle * 7 + at * 3 + index * 5 + n)) % WINDOWS, back = out * -0.05;
        const sheets = door ? 1 : Math.max(1, Math.round(o.width / 1.1)), sheet = o.width / sheets;
        for (let i = 0; i < sheets; i++) {
          const l = p + i * sheet, r = l + sheet;
          put(door ? wood : windowGlass(kit, kind), l, r, sill, high, 0.05, back, !door);
          for (const x of [l, r]) put(dark, x - 0.025, x + 0.025, sill, high, 0.09, back);
        }
        for (const h of [sill + 0.02, high - 0.02]) put(dark, p, q, h - 0.025, h + 0.025, 0.09, back);
        // A light frame around the hole.
        for (const [l, r] of [[p - 0.09, p], [q, q + 0.09]]) put(band, l, r, sill, high + 0.09, 0.06, out * 0.11);
        put(band, p, q, high, high + 0.09, 0.06, out * 0.11);
        if (o.kind === "window") {
          put(band, p - 0.13, q + 0.13, sill - 0.07, sill, 0.2, out * 0.12);
          // A small roof keeps the rain and the high sun away.
          if (!tall && o.width > 1) put(band, p - 0.2, q + 0.2, high + 0.18, high + 0.27, 0.5, out * 0.34);
        } else if (o.main) {
          put(steel, q - 0.16, q - 0.12, 0.85, 1.25, 0.05, out * 0.02);
          put(band, p - 0.55, q + 0.55, DOOR_TOP + 0.2, DOOR_TOP + 0.36, 1.3, out * 0.65);
          put(wood, p - 0.5, q + 0.5, DOOR_TOP + 0.17, DOOR_TOP + 0.2, 1.2, out * 0.62);
          for (const x of [p - 0.28, q + 0.28]) put(streetLamp(kit), x - 0.05, x + 0.05, 1.6, 1.85, 0.08, out * 0.18);
          if (ground) for (const [deep, low] of [[1.1, 0], [1.45, -0.1]]) put(paveStep(kit), p - 0.4, q + 0.4, bottom - y, low, deep, out * (deep / 2 + 0.1));
        }
      }
      solid(cursor, end, 0, storey);
    }
  };

  const single = new Boxes(), last = storeys.length - 1;
  // The floor sticks out a little, so a person can count the floors.
  storeys.forEach(({ level, y, here: marked }, index) => {
    const c = homeCentre(level), line = marked || storeys[index - 1]?.here ? here : band;
    if (index) for (const r of level.rooms) {
      const out = r.balcony ? 0.02 : 0.32;
      single.add(line, r.x + r.w / 2 - c.x, y - 0.1, r.y + r.d / 2 - c.y, r.w + out, BAND, r.d + out);
    }
  });
  draw(single, storeys[0], 0);
  if (last) draw(single, storeys[last], last);
  roofThings(kit, single, storeys[last], storey);
  group.add(single.build());
  // The floors between are the same three, again and again. A tower of 200 floors stays quick.
  for (let kind = 1; kind <= 3 && kind < last; kind++) {
    const same = storeys.filter((_, i) => i && i < last && (i - kind) % 3 === 0), boxes = new Boxes();
    draw(boxes, storeys[kind], kind);
    group.add(boxes.build(same.map(({ y }) => y - storeys[kind].y)));
  }
  return group;
}

/** A plan with drawn walls has narrow spaces between its rooms. Behind a wall with a room this near is no open air. */
const NEAR = 0.45;

/** The parts of the walls that a person sees from outside. */
export function outerPieces(level: Level) {
  const closed = level.rooms.filter((r) => !r.balcony), covered = [...closed.map((r) => ({ x1: r.x, y1: r.y, x2: r.x + r.w, y2: r.y + r.d })), ...(level.patches ?? [])];
  return wallPieces(level).flatMap((piece) => {
    const { horizontal, at, from, to, a, b } = piece, face = a && !a.room.balcony ? a : b && !b.room.balcony ? b : a ?? b;
    if (!face || (a && b && !a.room.balcony && !b.room.balcony)) return [];
    const across = at + (face === a ? NEAR : -NEAR), count = Math.max(1, Math.ceil((to - from) / 0.25)), step = (to - from) / count;
    const parts: { from: number; to: number }[] = [];
    for (let i = 0; i < count; i++) {
      const along = from + (i + 0.5) * step, [x, y] = horizontal ? [along, across] : [across, along];
      if (covered.some((r) => x > r.x1 - 0.05 && x < r.x2 + 0.05 && y > r.y1 - 0.05 && y < r.y2 + 0.05)) continue;
      const before = parts.at(-1), start = from + i * step;
      if (before && Math.abs(before.to - start) < 0.001) before.to = start + step;
      else parts.push({ from: start, to: start + step });
    }
    return parts.map((part) => ({ ...piece, ...part, face }));
  });
}

const paveStep = (kit: Kit) => kit.surface("travertine", 0.6);

/** The stair room and the water tank, as most flat roofs have. */
function roofThings(kit: Kit, boxes: Boxes, { level, y }: Storey, storey: number) {
  const c = homeCentre(level), roof = y + storey + 0.09;
  const r = level.rooms.find((room) => room.type === "stairs") ?? level.rooms.filter((room) => !room.balcony).sort((p, q) => q.w * q.d - p.w * p.d)[0];
  if (!r) return;
  const w = Math.min(3.2, r.w), d = Math.min(2.6, r.d), x = r.x + r.w / 2 - c.x, z = r.y + r.d / 2 - c.y, plaster = kit.surface("plaster", 0.9, kit.c.wall);
  boxes.add(plaster, x, roof + 1.15, z, w, 2.3, d);
  boxes.add(kit.surface("plaster", 0.85, OPEN_AIR.trim), x, roof + 2.36, z, w + 0.4, 0.14, d + 0.4);
}

/** The windows and doors of one piece of outer wall, in order. A door to a shared corridor does not show from the street. */
export function outerHoles(home: Home, level: Level, { horizontal, at, from, to }: { horizontal: boolean; at: number; from: number; to: number }, face: Face): Opening[] {
  const along = (o: Opening) => (horizontal ? o.x : o.y);
  if (home.sharedSides.includes(face.side)) return [];
  // In a plan with drawn walls, a window is in the middle of its wall, and the wall is beside the room.
  const near = level.blocks?.length ? 0.3 : 0.01;
  return level.openings
    .filter((o) => Math.abs((horizontal ? o.y : o.x) - at) < near && along(o) > from && along(o) < to)
    .sort((p, q) => along(p) - along(q));
}
