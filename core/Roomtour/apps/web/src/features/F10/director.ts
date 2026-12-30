import { Vector3 } from "three";
import { homeCentre, openingsOf, type Home, type Level, type Room, type RoomType } from "../F4-F8/home";
import type { Item } from "../F4-F8/fit";
import { positionsIn } from "../F11/positions";
import type { Rect, Spot } from "../plan-to-home/parts/three/walk";
import { findWays, measure, smooth } from "./path";

export type Angle = "walk" | "orbit";
/** Where the camera is and where it looks, and the room around it. Null: the home from outside. */
export type Shot = { from: Vector3; to: Vector3; room: string | null };
/** `at` gives the camera for each moment, from 0 (start) to 1 (end). */
export type Move = { seconds: number; at: (part: number) => Shot; /** The way on the floor, for a walk. */ way?: Spot[] };

/** The height of the eyes, as in the 3D view. */
const EYE = 1.35;
const ORBIT_SECONDS = 12;
/** FR-10.4: a clip has 10 to 20 seconds. */
const LEAST = 10, MOST = 20;
/** Metres in one second, slower than a person walks in the 3D view. */
const PACE = 1.15;
/** After this part of the time the person stands still and looks around. */
const ARRIVED = 0.84;
/** So many metres before the end, the camera already turns to the room. Else it looks at the wall in front of it. */
const LOOK_BACK = 2.2;
/** The rooms that a buyer wants to see, in this order. */
const TOUR: RoomType[][] = [["living"], ["kitchen", "dining"], ["mainBedroom", "bedroom"]];

const biggest = (rooms: Room[]) => rooms.reduce<Room | null>((a, b) => (!a || b.w * b.d > a.w * a.d ? b : a), null);

/** The camera goes around the home or one room, high enough to see over the walls. `aspect` is the width of the clip for a height of 1. */
export function orbit(level: Level, room: Room | null, floorY: number, aspect: number): Move {
  const c = homeCentre(level), rooms = room ? [room] : level.rooms;
  const x1 = Math.min(...rooms.map((r) => r.x)), x2 = Math.max(...rooms.map((r) => r.x + r.w));
  const y1 = Math.min(...rooms.map((r) => r.y)), y2 = Math.max(...rooms.map((r) => r.y + r.d));
  const to = new Vector3((x1 + x2) / 2 - c.x, floorY + 0.7, (y1 + y2) / 2 - c.y);
  const size = Math.max(x2 - x1, y2 - y1, 3);
  // The walls beside one room are in the way, so the camera looks almost straight down into it.
  // A tall clip shows less to the left and the right, so there the camera is farther away.
  const away = (room ? size * 0.8 + 0.9 : size * 1.35 + 1.6) * Math.max(1, 1 / aspect);
  const high = away * (room ? 2.3 : 0.85);
  return {
    seconds: ORBIT_SECONDS,
    at: (part) => {
      const angle = 0.3 + part * Math.PI * 1.25;
      return { from: new Vector3(to.x + Math.sin(angle) * away, floorY + high, to.z + Math.cos(angle) * away), to, room: null };
    },
  };
}

type Ways = { solids: Rect[]; floors: Rect[] };

/** A person walks from the main door through the best rooms, or from the door of one room into it. */
export function walk(home: Home, level: Level, room: Room | null, items: Item[], ways: Ways, floorY: number): Move {
  const c = homeCentre(level);
  const spot = (x: number, y: number): Spot => ({ x: x - c.x, z: y - c.y });
  const inside = level.rooms.filter((r) => !r.balcony);
  const views = (r: Room) => positionsIn(r, items).map(({ from, to }) => ({ from: spot(...from), to: spot(...to) }));
  const far = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

  const tour = room ? [room] : TOUR.flatMap((types) => biggest(inside.filter((r) => types.includes(r.type))) ?? []);
  if (!tour.length) tour.push(biggest(inside) ?? level.rooms[0]);
  const doors = level.rooms.flatMap((r) => openingsOf(level, r, home.sharedSides).map((o) => ({ ...o, room: r })))
    .filter((o) => o.kind !== "window" && (room ? o.room.id === room.id : o.main));
  // A way through a balcony is not how a person comes in.
  const door = doors.find((o) => room && !o.toOutside) ?? doors[0];
  const find = findWays(ways.solids, ways.floors);

  let last = views(tour[0])[0], from = door ? spot(door.x, door.y) : last.from;
  let points: Spot[] = [];
  for (const r of tour) {
    // The place far from the door shows the whole room on the way to it.
    const choice = views(r).sort((a, b) => far(b.from, from) - far(a.from, from));
    for (const view of choice) {
      const way = find(from, view.from);
      if (!way) continue;
      if (points.length && measure([...points, ...way]).length > PACE * (MOST - 1) * ARRIVED) break;
      points.push(...way);
      [from, last] = [view.from, view];
      break;
    }
  }
  // No way at all, for example a plan without a door: go a few steps into the room.
  if (measure(points.length ? points : [last.from]).length < 0.5) {
    points = [last.from, { x: last.from.x + (last.to.x - last.from.x) * 0.2, z: last.from.z + (last.to.z - last.from.z) * 0.2 }];
  }

  const path = measure(smooth(points)), end = path.at(path.length);
  const seconds = Math.min(MOST, Math.max(LEAST, path.length / PACE / ARRIVED));
  // At the end the person looks back across the room.
  const final = Math.atan2(last.to.x - end.x, last.to.z - end.z);
  const roomAt = ({ x, z }: Spot) => level.rooms.find((r) => x + c.x >= r.x && x + c.x <= r.x + r.w && z + c.y >= r.y && z + c.y <= r.y + r.d)?.id;

  // Each direction depends on the one before it, so all of them are made one time.
  const COUNT = 600;
  const turns: number[] = [];
  for (let i = 0; i <= COUNT; i++) {
    const part = i / COUNT, metres = (path.length * part) / ARRIVED;
    const here = path.at(metres), ahead = path.at(metres + 1);
    const before = turns[i - 1];
    let wish = far(here, ahead) > 0.3 && metres < Math.max(path.length - LOOK_BACK, path.length / 3) ? Math.atan2(ahead.x - here.x, ahead.z - here.z) : final;
    if (part > ARRIVED) wish += Math.sin(((part - ARRIVED) / (1 - ARRIVED)) * Math.PI) * 0.3;
    if (before === undefined) turns.push(wish);
    // A part of the turn at each moment, on the short side, so the head turns softly.
    else turns.push(before + Math.atan2(Math.sin(wish - before), Math.cos(wish - before)) * Math.min(1, (seconds / COUNT) * 2.2));
  }
  let lastRoom = roomAt(path.at(0)) ?? tour[0].id;
  return {
    seconds,
    way: Array.from({ length: COUNT }, (_, i) => path.at((path.length * i) / COUNT)),
    at: (part) => {
      const here = path.at((path.length * Math.min(part, ARRIVED)) / ARRIVED);
      const turn = turns[Math.round(part * COUNT)];
      // Under a door, the last room stays.
      lastRoom = roomAt(here) ?? lastRoom;
      const eye = new Vector3(here.x, floorY + EYE, here.z);
      return { from: eye, to: eye.clone().add(new Vector3(Math.sin(turn), -0.07, Math.cos(turn))), room: lastRoom };
    },
  };
}
