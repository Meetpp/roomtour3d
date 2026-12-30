import { airflow, type Airflow } from "../F4-F8/airflow.ts";
import { openingsOf, sideBearing, type Level, type Place, type Room, type RoomType, type Side } from "../F4-F8/home.ts";
import type { HomeDesign } from "../F4-F8/plan-design.ts";
import { roomSun, sunDates, sunDay, type SunTimes } from "../F4-F8/sun.ts";
import { toDirection, type Direction } from "../F4-F8/vastu.ts";
import { innerGaps } from "../plan-to-home/parts/three/gaps.ts";
import { en } from "../../i18n/en.ts";

const t = en.compare;

/** One unit of a building. A value that nobody gave is null, and shows "Not available". */
export type Unit = {
  no: string;
  /** 0 is the ground floor. */
  floor: number | null;
  /** In the currency of the building. */
  price: number | null;
  /** Compass direction of the top of the plan. */
  northDeg: number | null;
  /** Sides that touch a neighbour or a shared corridor. */
  sharedSides: Side[];
  /** The rooms in metres, in the format of F4 to F8. Empty: there is no plan yet. */
  levels: Level[];
  /** The ids of the rooms outside the outer walls: a balcony. They do not count in the area. */
  outside?: string[];
  /** F4 to F8 know only rectangles, so an L-shaped room has more of them: the id of each other part, and of its room. */
  partOf?: Record<string, string>;
  /** Only when the two units are in different buildings of the builder: the building of this one. */
  of?: Omit<Building, "units" | "currency"> & { address: string };
  /** For the 3D view: the height of the rooms, and the furniture and the colours that the business saved. */
  ceiling?: number;
  design?: HomeDesign | null;
};

/** What one link opens. All units have one builder, so two builders are never on one screen. */
export type Building = {
  name: string;
  floors: number | null;
  currency: string;
  place: Place | null;
  units: Unit[];
};

export type Value =
  | { kind: "area"; squareMetres: number }
  /** `parts`: the other rectangles of an L-shaped room. */
  | { kind: "size"; width: number; depth: number; parts?: { width: number; depth: number }[] }
  | { kind: "price"; amount: number }
  | { kind: "sun"; sun: SunTimes }
  | { kind: "airflow"; score: Airflow }
  | { kind: "direction"; direction: Direction }
  /** `floors`: only when the unit brings its own building. */
  | { kind: "floor"; floor: number; floors?: number | null }
  | { kind: "text"; text: string }
  /** The plan is there, and it does not have this room. */
  | { kind: "noRoom" };

export type Fact = { name: string; values: [Value | null, Value | null] };
export type FactGroup = {
  id: "sizes" | "cost" | "sun" | "airflow" | "position";
  /** FR-12.5: the screen shows the label "Estimate". */
  estimate: boolean;
  facts: Fact[];
};

/** A link for one unit has nothing to compare with (FR-12.1). */
export const canCompare = (building: Building) => building.units.length > 1;

export type Mark = "same" | "different" | "unknown";
/** The text decides, because the buyer sees only that. A missing fact is not a difference. */
export const markOf = (a: string | null, b: string | null): Mark =>
  a === null || b === null ? "unknown" : a === b ? "same" : "different";

/** "Show only the differences" hides what is the same. Nobody knows that of a missing fact, so it stays. */
export const isHidden = (mark: Mark, onlyDifferent: boolean) => onlyDifferent && mark === "same";

/** The order of the rooms on the screen. */
const ROOM_ORDER: Record<RoomType, number> = {
  living: 0, kitchen: 1, dining: 2, mainBedroom: 3, bedroom: 4, toilet: 5, prayer: 6, store: 7, hall: 8, stairs: 9,
};
const ROOM_TYPES = (Object.keys(ROOM_ORDER) as RoomType[]).sort((a, b) => ROOM_ORDER[a] - ROOM_ORDER[b]);
const BEDROOMS: RoomType[] = ["mainBedroom", "bedroom"];
const TO_STAY_IN: RoomType[] = ["living", "kitchen", "dining", ...BEDROOMS];

// The sun on these two days is the same each year.
const DAYS = sunDates(2026);
const ALL_OPEN = new Set<string>();

type Placed = { level: Level; room: Room };
type RoomPair = { type: RoomType; name: string; rooms: [Placed | undefined, Placed | undefined] };

/** The same facts in the same order for both units, or null when there are no two units to compare. */
export function compareUnits(building: Building, chosen: [string, string]): FactGroup[] | null {
  const [a, b] = chosen.map((no) => building.units.find((unit) => unit.no === no));
  if (!a || !b || a === b) return null;

  const both = (value: (unit: Unit) => Value | null): Fact["values"] => [value(a), value(b)];
  const pairs = pairRooms(a, b);
  const inRooms = (types: RoomType[], value: (placed: Placed, unit: Unit) => Value | null) =>
    pairs.filter((pair) => types.includes(pair.type)).map(({ name, rooms }): Fact => {
      const one = (unit: Unit, placed: Placed | undefined) =>
        placed ? value(placed, unit) : unit.levels.length ? { kind: "noRoom" as const } : null;
      return { name, values: [one(a, rooms[0]), one(b, rooms[1])] };
    });

  const sunOn = (date: string, name: (room: string) => string) => {
    const days = new Map([a, b].map((unit) => {
      const place = placeOf(building, unit);
      return [unit, place && sunDay(place, date)];
    }));
    return inRooms(BEDROOMS, ({ level, room }, unit) => {
      const { sharedSides, northDeg } = unit, day = days.get(unit);
      return day && northDeg !== null ? { kind: "sun", sun: roomSun(level, room, sharedSides, northDeg, day) } : null;
    }).map((fact) => ({ ...fact, name: name(fact.name) }));
  };
  const june = sunOn(DAYS.june, t.june), december = sunOn(DAYS.december, t.december);

  return [
    {
      id: "sizes",
      estimate: true,
      facts: [
        { name: t.grossArea, values: both(grossArea) },
        ...inRooms(ROOM_TYPES, sizeOf),
      ],
    },
    {
      id: "cost",
      estimate: false,
      facts: [{ name: t.price, values: both(({ price }) => (price === null ? null : { kind: "price", amount: price })) }],
    },
    // Both days of one bedroom are next to each other.
    { id: "sun", estimate: true, facts: june.flatMap((fact, index) => [fact, december[index]]) },
    {
      id: "airflow",
      estimate: true,
      facts: inRooms(TO_STAY_IN, ({ level, room }, { sharedSides }) => (
        { kind: "airflow", score: airflow(level, room, sharedSides, ALL_OPEN) })),
    },
    {
      id: "position",
      estimate: false,
      facts: [
        ...(a.of && b.of ? [
          { name: t.building, values: [textValue(a.of.name), textValue(b.of.name)] as Fact["values"] },
          { name: t.address, values: [textValue(a.of.address), textValue(b.of.address)] as Fact["values"] },
        ] : []),
        { name: t.mainDoor, values: both(mainDoor) },
        { name: t.floor, values: both(({ floor, of }) => (floor === null ? null : { kind: "floor", floor, ...(of && { floors: of.floors }) })) },
      ],
    },
  ];
}

export const placeOf = (building: Building, unit: Unit): Place | null => (unit.of ? unit.of.place : building.place);

const textValue = (text: string): Value | null => (text ? { kind: "text", text } : null);

/** Each room one time, also when it has more than one part. */
const placedRooms = (unit: Unit): Placed[] =>
  unit.levels.flatMap((level) => level.rooms.filter(({ id }) => !unit.partOf?.[id]).map((room) => ({ level, room })));

function sizeOf({ level, room }: Placed, { partOf }: Unit): Value {
  const parts = level.rooms.filter(({ id }) => partOf?.[id] === room.id).map(({ w, d }) => ({ width: w, depth: d }));
  return { kind: "size", width: room.w, depth: room.d, ...(parts.length && { parts }) };
}

/** A space between two rooms that is not as wide as this is a wall. */
const WALL = 0.5;

/** The floor inside the outer walls, with the walls between the rooms. A balcony does not count. */
function grossArea(unit: Unit): Value | null {
  if (!unit.levels.length) return null;
  const floors = unit.levels.flatMap((level) => {
    const rooms = level.rooms
      .filter(({ id }) => !unit.outside?.includes(id))
      .map(({ x, y, w, d }) => ({ x, y, width: w, depth: d }));
    return [...rooms, ...innerGaps(rooms).filter(({ width, depth }) => Math.min(width, depth) < WALL)];
  });
  return { kind: "area", squareMetres: floors.reduce((sum, { width, depth }) => sum + width * depth, 0) };
}

function mainDoor({ levels, northDeg }: Unit): Value | null {
  if (northDeg === null) return null;
  for (const level of levels) for (const room of level.rooms) {
    // The reader of a plan can mark a door between two rooms. That is not the door of the home.
    const door = openingsOf(level, room, []).find((opening) => opening.main && opening.toOutside);
    if (door) return { kind: "direction", direction: toDirection(sideBearing(door.side, northDeg)) };
  }
  return null;
}

/** Rooms of the same type and name go together. The others follow the order of the plan. */
function pairRooms(a: Unit, b: Unit): RoomPair[] {
  return ROOM_TYPES.flatMap((type) => {
    const left = placedRooms(a).filter(({ room }) => room.type === type);
    const rest = placedRooms(b).filter(({ room }) => room.type === type);
    const partners = left.map(({ room }) => {
      const at = rest.findIndex((other) => sameName(other.room, room));
      return at < 0 ? undefined : rest.splice(at, 1)[0];
    });
    const pairs = left.map((one, index): RoomPair["rooms"] => [one, partners[index] ?? rest.shift()]);
    return [...pairs, ...rest.map((other): RoomPair["rooms"] => [undefined, other])]
      .map((rooms) => ({ type, name: pairName(rooms), rooms }));
  });
}

const sameName = (a: Room, b: Room) => a.name.trim().toLowerCase() === b.name.trim().toLowerCase();

/** Two plans can have different names for one room. Then the buyer sees both names. */
function pairName([a, b]: RoomPair["rooms"]): string {
  if (a && b && !sameName(a.room, b.room)) return `${a.room.name} / ${b.room.name}`;
  return (a ?? b)!.room.name;
}
