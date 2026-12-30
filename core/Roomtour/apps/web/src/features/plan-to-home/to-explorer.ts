/**
 * From a plan of the API to the home of the "Sun and rooms" screen (F4-F8), so an uploaded
 * plan opens in the same viewer as the sample homes: room labels, furniture, sun, airflow, design.
 *
 * Both formats are in metres, with x to the right and y down, and an opening by its centre.
 */

import type { Plan, PlanHome, PlanRoom } from "@/api";
import { bareSides } from "../F4-F8/walls.ts";
import { FROM_PLAN, wallPieces, type Home as ExplorerHome, type Level, type Opening, type PlanItem, type Room as ExplorerRoom, type RoomType } from "../F4-F8/home.ts";
import { innerGaps } from "./parts/three/gaps.ts";
import { boxOf } from "./plan-home.ts";

/** Used for the sun and the weather until the person sets the address on the check screen. */
export const PLACE_UNTIL_SET = { name: "Example location: Pune", lat: 18.5204, lon: 73.8567, timezone: "Asia/Kolkata", example: true };

// The viewer has no balcony and no "other". A hall gets no furniture, which suits both.
const TYPES: Record<PlanRoom["type"], RoomType> = {
  living: "living", kitchen: "kitchen", dining: "dining", mainBedroom: "mainBedroom", bedroom: "bedroom",
  toilet: "toilet", prayer: "prayer", store: "store", stairs: "stairs", hall: "hall", balcony: "hall", other: "hall",
};

/** "HALL/DINING": one room to sit and to eat. It is a living room, and its name brings the dining table (fit.ts). */
const SEATS = /\b(hall|living|drawing|lounge)\b/i;

/** An open end of a corridor is at least this wide. A smaller one is a hole in the drawing. */
const OPEN_END = 0.8;
/** The server gives each larger space between rooms a name and a floor. */
const SMALL_SPACE = 0.5;

/** A smaller part of a room is a niche. The wall goes straight past it. */
const SMALL_PART = 0.5;

const round = (value: number) => Math.round(value * 1000) / 1000;

export function toExplorerHome(plan: Pick<Plan, "id" | "name">, home: PlanHome): ExplorerHome {
  const boxes = home.rooms.map(boxOf);
  const parts = home.rooms.map((room) => rectanglesOf(room.corners));
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const address = home.address;
  const floors = Math.max(1, home.floors ?? 1);

  const rooms: ExplorerRoom[] = home.rooms.flatMap((room, index) => parts[index].map((part, n) => ({
    // The largest part is the room. The others get no furniture of their own.
    id: n ? `${room.id}-part-${n + 1}` : room.id,
    name: room.name,
    type: n ? "hall" : room.type === "dining" && SEATS.test(room.name) ? "living" : TYPES[room.type],
    x: round(part.x - left),
    y: round(part.y - top),
    w: round(part.w),
    d: round(part.d),
    ...(room.type === "balcony" ? { balcony: true } : {}),
    ...(n ? { partOf: room.id } : {}),
  })));

  const openings: Opening[] = home.openings.map((opening) => ({
    id: opening.id,
    kind: opening.kind,
    x: round(opening.x - left),
    y: round(opening.y - top),
    width: opening.width,
    main: opening.main,
    ...(opening.kind === "passage" ? { open: true } : {}),
  }));

  const level: Level = { index: 0, name: "This home", rooms, openings: [...openings, ...openSides(rooms), ...joins(rooms)] };
  const move = <T extends { x1: number; y1: number; x2: number; y2: number }>({ x1, y1, x2, y2 }: T) =>
    ({ x1: round(x1 - left), y1: round(y1 - top), x2: round(x2 - left), y2: round(y2 - top) });
  if (home.wallBlocks.length) {
    level.blocks = home.wallBlocks.map(move);
    level.patches = patches(rooms);
    level.openings.push(...openEnds(level));
  }
  if (home.furniture.length) level.furniture = planItems(home, rooms, left, top);
  const { index: _index, ...layout } = level;

  return {
    id: plan.id,
    kind: "flat",
    name: plan.name,
    place:
      address && address.lat !== null && address.lon !== null
        ? { name: address.name, lat: address.lat, lon: address.lon, timezone: address.timezone ?? PLACE_UNTIL_SET.timezone }
        : PLACE_UNTIL_SET,
    northDeg: home.northDeg ?? 0,
    ceiling: home.wallHeight,
    sharedSides: [],
    floors,
    unitFloor: Math.min(Math.max(home.unitFloor ?? 0, 0), floors),
    // A plan has no price. The viewer hides the price when it is 0.
    price: { amount: 0, currency: "INR" },
    layouts: [layout],
  };
}

type Rectangle = { x: number; y: number; w: number; d: number };

/**
 * The viewer knows only rectangles, so an L shape becomes two of them, the largest first.
 * One rectangle around the L would cover the room in its corner.
 */
export function rectanglesOf(corners: [number, number][]): Rectangle[] {
  const xs = [...new Set(corners.map(([x]) => x))].sort((a, b) => a - b);
  const ys = [...new Set(corners.map(([, y]) => y))].sort((a, b) => a - b);
  const inside = (x: number, y: number) => {
    let hit = false;
    corners.forEach(([x1, y1], n) => {
      const [x2, y2] = corners[(n + 1) % corners.length];
      if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) hit = !hit;
    });
    return hit;
  };
  const free = ys.slice(1).map((y, j) => xs.slice(1).map((x, i) => inside((xs[i] + x) / 2, (ys[j] + y) / 2)));
  const parts: Rectangle[] = [];
  for (;;) {
    let best: { size: number; cells: [number, number, number, number] } | null = null;
    for (let j = 0; j < free.length; j++) for (let i = 0; i < free[j].length; i++) {
      let end = xs.length - 1;
      for (let k = j; k < free.length && free[k][i]; k++) {
        let to = i;
        while (to < end && free[k][to]) to++;
        end = to;
        const size = (xs[end] - xs[i]) * (ys[k + 1] - ys[j]);
        if (Math.min(xs[end] - xs[i], ys[k + 1] - ys[j]) >= SMALL_PART && size > (best?.size ?? 0)) best = { size, cells: [i, j, end, k + 1] };
      }
    }
    if (!best) break;
    const [i, j, end, last] = best.cells;
    for (let k = j; k < last; k++) free[k].fill(false, i, end);
    parts.push({ x: xs[i], y: ys[j], w: xs[end] - xs[i], d: ys[last] - ys[j] });
  }
  return parts.length ? parts : [{ x: xs[0], y: ys[0], w: xs[xs.length - 1] - xs[0], d: ys[ys.length - 1] - ys[0] }];
}

/** No wall between the parts of one room. */
function joins(rooms: ExplorerRoom[]): Opening[] {
  const whole = (room?: ExplorerRoom) => room?.id.split("-part-")[0];
  return wallPieces({ index: 0, name: "", rooms, openings: [] }).flatMap(({ horizontal, at, from, to, a, b }, index) => {
    if (!a || !b || whole(a.room) !== whole(b.room)) return [];
    const middle = round((from + to) / 2);
    return [{ id: `join-${index}`, kind: "passage" as const, open: true, x: horizontal ? middle : at, y: horizontal ? at : middle, width: round(to - from) }];
  });
}

/** The outer sides of a balcony are open. As a window each one brings the sun and the air. */
function openSides(rooms: ExplorerRoom[]): Opening[] {
  return wallPieces({ index: 0, name: "", rooms, openings: [] }).flatMap(({ horizontal, at, from, to, a, b }, index) => {
    if ((a && b) || !(a ?? b)?.room.balcony) return [];
    const middle = round((from + to) / 2);
    return [{ id: `balcony-${index}`, kind: "window" as const, x: horizontal ? middle : at, y: horizontal ? at : middle, width: round(to - from) }];
  });
}

/** A lobby or a corridor that the plan leaves open to the outside has no wall there. */
function openEnds(level: Level): Opening[] {
  return bareSides(level).flatMap(({ horizontal, at, span: [from, to], a, b }, index) => {
    const room = (a ?? b)?.room;
    if ((a && b) || room?.type !== "hall" || room.balcony || to - from < OPEN_END) return [];
    const middle = round((from + to) / 2);
    return [{ id: `open-${index}`, kind: "passage" as const, open: true, x: horizontal ? middle : at, y: horizontal ? at : middle, width: round(to - from) }];
  });
}

/** The strips between rooms where the plan prints nothing. A wall covers most of them, and the floor goes on below it. */
function patches(rooms: ExplorerRoom[]) {
  return innerGaps(rooms.map(({ x, y, w, d }) => ({ x, y, width: w, depth: d })))
    .filter((gap) => Math.min(gap.width, gap.depth) < SMALL_SPACE)
    .map(({ x, y, width, depth }) => ({ x1: x, y1: y, x2: x + width, y2: y + depth }));
}

function planItems(home: PlanHome, rooms: ExplorerRoom[], left: number, top: number): PlanItem[] {
  return home.furniture.flatMap((piece) => {
    const x = round(piece.x - left), y = round(piece.y - top);
    const room = rooms.find((r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.d);
    if (!room) return [];
    return [{ id: `${room.id}${FROM_PLAN}${piece.id}`, roomId: room.id, type: piece.kind, x, y, w: piece.width, d: piece.depth, rot: piece.turn }];
  });
}
