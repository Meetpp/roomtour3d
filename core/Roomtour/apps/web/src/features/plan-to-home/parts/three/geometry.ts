/**
 * Turns the rooms we read from a plan into boxes a 3D scene can draw.
 *
 * The plan is in centimetres measured from its top left. Three.js works in
 * metres with Y up, so everything here divides by 100 and maps the plan's
 * y (down the page) onto the scene's z (away from the camera). The home is
 * centred on the origin, so a camera pointed at 0,0,0 always frames it.
 */

import type { Home, Opening, Room } from "../../sample";
import { innerGaps } from "./gaps.ts";

/** Metres per plan unit. The plan is in centimetres. */
const SCALE = 0.01;

/** How thick a wall is drawn, in metres. Each wall sits inside its own room. */
export const WALL_THICKNESS = 0.1;

/** A window starts here and a door and a window both end here, in metres. */
const SILL_HEIGHT = 0.9;
const OPENING_HEAD = 2.1;

export type Box = {
  /** Centre of the box, in metres. */
  position: [number, number, number];
  /** Full size of the box, in metres. */
  size: [number, number, number];
};

export type RoomModel = {
  id: string;
  name: string;
  /** The floor slab. */
  floor: Box;
  /** Wall pieces, already cut around the doors and windows. */
  walls: Box[];
  /** The holes themselves, drawn as thin panes so a door reads as a door. */
  panes: { kind: Opening["kind"]; box: Box }[];
  /** Where a person stands in this room, at eye height. */
  eye: [number, number, number];
  /** Which way they face when they arrive, in radians. */
  yaw: number;
  /** Centre of the floor, in metres. */
  centre: [number, number, number];
};

export type HomeModel = {
  rooms: RoomModel[];
  /** Floors for the space between rooms, such as a corridor. They have no walls of their own. */
  gaps: Box[];
  /** Size of the whole home in metres. */
  width: number;
  depth: number;
  height: number;
  /** Half the diagonal. A camera this far out always sees everything. */
  radius: number;
};

type Span = { start: number; end: number };

/** Centimetres. */
const GLASS_DOOR = 160;

/**
 * Cuts the openings out of a wall's length and returns the solid runs left.
 * Openings that overlap or hang off the end are clamped, so bad plan data
 * cannot produce a wall with negative length.
 */
function solidRuns(length: number, openings: Opening[]): Span[] {
  const holes: Span[] = openings
    .map((opening) => ({
      start: Math.max(0, Math.min(length, opening.offset * SCALE)),
      end: Math.max(0, Math.min(length, (opening.offset + opening.width) * SCALE)),
    }))
    .filter((hole) => hole.end > hole.start)
    .sort((a, b) => a.start - b.start);

  const runs: Span[] = [];
  let cursor = 0;
  for (const hole of holes) {
    if (hole.start > cursor) runs.push({ start: cursor, end: hole.start });
    cursor = Math.max(cursor, hole.end);
  }
  if (cursor < length) runs.push({ start: cursor, end: length });
  return runs;
}

/**
 * Builds one side of a room. `along` is the axis the wall runs on, and the
 * wall is pushed inside the room so two neighbouring rooms never fight for
 * the same surface.
 */
function buildWall(
  room: Room,
  wall: Opening["wall"],
  wallHeight: number
): { walls: Box[]; panes: RoomModel["panes"] } {
  const x = room.x * SCALE;
  const z = room.y * SCALE;
  const w = room.width * SCALE;
  const d = room.depth * SCALE;
  const t = WALL_THICKNESS;
  const half = t / 2;

  const horizontal = wall === "north" || wall === "south";
  const length = horizontal ? w : d;
  const openings = room.openings.filter((opening) => opening.wall === wall);

  // Where the wall's centre line sits, and which way "along" runs.
  const fixed =
    wall === "north" ? z + half
    : wall === "south" ? z + d - half
    : wall === "west" ? x + half
    : x + w - half;
  const origin = horizontal ? x : z;

  const place = (from: number, to: number, bottom: number, top: number): Box => {
    const mid = origin + (from + to) / 2;
    const height = top - bottom;
    return {
      position: horizontal
        ? [mid, bottom + height / 2, fixed]
        : [fixed, bottom + height / 2, mid],
      size: horizontal ? [to - from, height, t] : [t, height, to - from],
    };
  };

  const walls: Box[] = [];
  for (const run of solidRuns(length, openings)) {
    walls.push(place(run.start, run.end, 0, wallHeight));
  }

  const panes: RoomModel["panes"] = [];
  for (const opening of openings) {
    const from = Math.max(0, Math.min(length, opening.offset * SCALE));
    const to = Math.max(0, Math.min(length, (opening.offset + opening.width) * SCALE));
    if (to <= from) continue;

    const head = Math.min(OPENING_HEAD, wallHeight);

    // The strip of wall above the opening. A passage is one open space, as the plan draws it.
    if (head < wallHeight && opening.kind !== "passage") walls.push(place(from, to, head, wallHeight));

    if (opening.kind === "window") {
      // The wall below the sill, then the glass itself.
      if (SILL_HEIGHT > 0) walls.push(place(from, to, 0, SILL_HEIGHT));
      panes.push({ kind: "window", box: place(from, to, SILL_HEIGHT, head) });
    } else if (opening.kind === "door") {
      // A wide door, for example to a balcony, is a sliding door of glass.
      panes.push({ kind: opening.width > GLASS_DOOR ? "window" : "door", box: place(from, to, 0, head) });
    }
    // A passage is only the hole.
  }

  return { walls, panes };
}

export function buildHome(home: Home): HomeModel {
  const wallHeight = home.wallHeight * SCALE;
  const right = Math.max(...home.rooms.map((r) => (r.x + r.width) * SCALE));
  const bottom = Math.max(...home.rooms.map((r) => (r.y + r.depth) * SCALE));

  // Shift everything so the middle of the home sits on the origin.
  const dx = -right / 2;
  const dz = -bottom / 2;
  const shift = (box: Box): Box => ({
    ...box,
    position: [box.position[0] + dx, box.position[1], box.position[2] + dz],
  });

  const rooms: RoomModel[] = home.rooms.map((room) => {
    const x = room.x * SCALE;
    const z = room.y * SCALE;
    const w = room.width * SCALE;
    const d = room.depth * SCALE;

    const walls: Box[] = [];
    const panes: RoomModel["panes"] = [];
    // A passage is open: the rooms around it already have the walls.
    for (const side of room.open ? [] : (["north", "south", "east", "west"] as const)) {
      const built = buildWall(room, side, wallHeight);
      walls.push(...built.walls);
      panes.push(...built.panes);
    }

    const cx = x + w / 2 + dx;
    const cz = z + d / 2 + dz;

    // A person arriving in a room looks at the window, not at a blank wall,
    // so face whatever is worth seeing: a window first, else the widest door.
    const shifted = panes.map((pane) => ({ kind: pane.kind, box: shift(pane.box) }));
    const wide = (pane: (typeof shifted)[number]) => Math.max(pane.box.size[0], pane.box.size[2]);
    const feature =
      shifted.find((pane) => pane.kind === "window") ??
      [...shifted].sort((one, two) => wide(two) - wide(one))[0] ?? null;

    let dirX = 0;
    let dirZ = 1;
    if (feature) {
      const fx = feature.box.position[0];
      const fz = feature.box.position[2];
      const len = Math.hypot(fx - cx, fz - cz) || 1;
      dirX = (fx - cx) / len;
      dirZ = (fz - cz) / len;
    }

    // Stand back from the feature so it sits in front of you, not on your nose,
    // but stay inside the room.
    const back = Math.min(w, d) * 0.3;
    const eyeX = cx - dirX * back;
    const eyeZ = cz - dirZ * back;

    // A camera with yaw y looks along (-sin y, 0, -cos y), so to face the
    // feature the yaw is atan2(-dx, -dz).
    const yaw = Math.atan2(-dirX, -dirZ);

    return {
      id: room.id,
      name: room.name,
      floor: {
        position: [cx, -0.02, cz],
        size: [w, 0.04, d],
      },
      walls: walls.map(shift),
      panes: shifted,
      eye: [eyeX, 1.6, eyeZ],
      yaw,
      centre: [cx, 0, cz],
    };
  });

  const gaps = innerGaps(home.rooms).map((gap) => ({
    position: [(gap.x + gap.width / 2) * SCALE + dx, -0.02, (gap.y + gap.depth / 2) * SCALE + dz] as [number, number, number],
    size: [gap.width * SCALE, 0.04, gap.depth * SCALE] as [number, number, number],
  }));

  return {
    rooms,
    gaps,
    width: right,
    depth: bottom,
    height: wallHeight,
    radius: Math.hypot(right, bottom) / 2,
  };
}
