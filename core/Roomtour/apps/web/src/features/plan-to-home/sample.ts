/**
 * The home that the plan screens draw. plan-home.ts makes it from a plan of the API.
 * There is no sample home here any more: a screen opens with `?plan=<id>` only.
 *
 * Units are centimetres, measured from the top left of the plan.
 */

export type Opening = {
  kind: "door" | "window" | "passage";
  /** Which wall of the room the opening sits on. */
  wall: "north" | "south" | "east" | "west";
  /** Distance along that wall from its start, in cm. */
  offset: number;
  width: number;
  /** The front door of the home. */
  main?: boolean;
};

export type Room = {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  /** How sure the reader is about this room, 0 to 1. */
  confidence: number;
  openings: Opening[];
  /** A corridor or a passage: open to its neighbours, so the 3D view draws its floor but no walls. */
  open?: boolean;
};

export type Home = {
  id: string;
  name: string;
  source: string;
  wallHeight: number;
  rooms: Room[];
};

export function areaSqm(room: Room): number {
  return (room.width * room.depth) / 10_000;
}

export function homeBounds(home: Home) {
  const right = Math.max(...home.rooms.map((r) => r.x + r.width));
  const bottom = Math.max(...home.rooms.map((r) => r.y + r.depth));
  return { width: right, depth: bottom };
}
