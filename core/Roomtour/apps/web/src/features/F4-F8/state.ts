import { t } from "@/messages";
import { basicFurniture, type Item } from "./fit";
import { buildLevels, type Home, type Level, type Place } from "./home";
import { applyLook, type LookId, type RoomLook, type Wall } from "./looks";
import type { Finish } from "./materials";

/** All that a buyer can change. The API saves exactly these fields. */
export type HomeState = {
  floors: number;
  unitFloor: number;
  northDeg: number;
  place: Place;
  wallColours: Record<string, string>;
  finishes: Record<string, Finish>;
  items: Item[];
  /** IDs of closed doors and windows. */
  closed: string[];
  /** The look of each room. The other fields hold only what the user changed after that. */
  rooms: Record<string, RoomLook>;
  walls: Record<string, Wall>;
};

export const MAX_FLOORS = 20;
const nameOf = (type: Item["type"]) => t(`item.${type}`);

/** Basic furniture in the look of each room. A room without a look gets the first one. */
function furnish(home: Home, levels: Level[], looks: Record<string, RoomLook> = {}) {
  let items = basicFurniture(levels, home.ceiling, nameOf);
  const rooms: Record<string, RoomLook> = {};
  for (const level of levels) for (const r of level.rooms) {
    const done = applyLook(level, r, items, home.ceiling, looks[r.id]?.look ?? "warm", nameOf);
    items = done.items;
    rooms[r.id] = looks[r.id] ?? done.room;
  }
  return { items, rooms };
}

export function firstState(home: Home): HomeState {
  const levels = buildLevels(home, home.floors);
  return {
    floors: home.floors,
    unitFloor: home.unitFloor,
    northDeg: home.northDeg,
    place: home.place,
    wallColours: {},
    finishes: {},
    ...furnish(home, levels),
    closed: [],
    walls: {},
  };
}

export const hasBasic = (state: HomeState) => state.items.some((i) => !i.added);

export function setBasic(home: Home, state: HomeState, on: boolean): HomeState {
  const own = state.items.filter((i) => i.added);
  return { ...state, items: on ? [...furnish(home, buildLevels(home, state.floors), state.rooms).items, ...own] : own };
}

/** Keep the furniture of the floors that stay. New floors get basic furniture. */
export function setFloors(home: Home, state: HomeState, floors: number): HomeState {
  const levels = buildLevels(home, floors);
  const rooms = new Set(levels.flatMap((l) => l.rooms.map((r) => r.id)));
  const items = state.items.filter((i) => rooms.has(i.roomId));
  const fresh = furnish(home, levels.filter((l) => l.index >= state.floors));
  if (hasBasic(state)) items.push(...fresh.items);
  return { ...state, floors, items, rooms: { ...state.rooms, ...fresh.rooms } };
}

/** Put a look on rooms of one floor. It replaces the colours and designs that the user chose there. */
export function setLook(home: Home, level: Level, state: HomeState, roomIds: string[], look: LookId): HomeState {
  let { items } = state;
  const rooms = { ...state.rooms };
  for (const r of level.rooms.filter((x) => roomIds.includes(x.id))) {
    const done = applyLook(level, r, items, home.ceiling, look, nameOf);
    items = done.items;
    rooms[r.id] = done.room;
  }
  const keep = <T,>(all: Record<string, T>) =>
    Object.fromEntries(Object.entries(all).filter(([key]) => !roomIds.includes(key.split(":")[0])));
  return { ...state, items, rooms, wallColours: keep(state.wallColours), finishes: keep(state.finishes), walls: keep(state.walls) };
}
