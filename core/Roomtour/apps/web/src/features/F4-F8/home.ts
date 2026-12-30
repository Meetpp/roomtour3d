// The home format of this part, and the two sample homes.
// Plan axes: x goes right, y goes down, in metres. Rooms are rectangles.
// ponytail: rectangles only. When the plan reader (F1) gives other shapes, change `boundary` and `containsItem`.

export type Side = "top" | "right" | "bottom" | "left";
export const SIDES: Side[] = ["top", "right", "bottom", "left"];

export type RoomType =
  | "living" | "kitchen" | "dining" | "mainBedroom" | "bedroom" | "toilet" | "prayer" | "store" | "stairs" | "hall";

export type Room = {
  id: string; name: string; type: RoomType; x: number; y: number; w: number; d: number;
  /** A balcony: its outer sides have a railing and no wall, and it has sun and air. */
  balcony?: boolean;
  /** The id of the whole room, for a smaller part of an L shape. A list shows only the whole room. */
  partOf?: string;
};

/** x and y are the centre of the opening. */
export type Opening = {
  id: string;
  kind: "door" | "window" | "passage";
  x: number;
  y: number;
  width: number;
  main?: boolean;
  /** A passage with no wall above it: two rooms are one open space. */
  open?: boolean;
};

/** A wall as an uploaded plan draws it: left, top, right and bottom. */
export type WallBlock = { x1: number; y1: number; x2: number; y2: number };
/** A part of the id of each item that comes from the plan. */
export const FROM_PLAN = "-plan-";
/** Furniture that an uploaded plan draws. x and y are its centre, rot is as in fit.ts. */
export type PlanItem = {
  id: string; roomId: string; x: number; y: number; w: number; d: number; rot: 0 | 90 | 180 | 270;
  type: "doubleBed" | "wardrobe" | "sofa" | "diningTable" | "coffeeTable" | "tvUnit" | "kitchenCounter" | "toilet" | "basin";
};

export type Level = {
  index: number; name: string; rooms: Room[]; openings: Opening[];
  /** Only for an uploaded plan: its walls, its furniture, and the small spaces between rooms that need a floor. */
  blocks?: WallBlock[];
  furniture?: PlanItem[];
  patches?: WallBlock[];
};

export type Place = {
  name: string; lat: number; lon: number; timezone: string;
  /** The person gave no address yet, so this place is only an example. */
  example?: boolean;
};

/** Each room once, with all its parts. An L shape has two or more. */
export const wholeRooms = (level: Level) =>
  level.rooms.filter((r) => !r.partOf).map((room) => ({ room, parts: level.rooms.filter((r) => r.id === room.id || r.partOf === room.id) }));

export type Home = {
  id: string;
  kind: "bungalow" | "flat";
  name: string;
  place: Place;
  /** Compass direction of the top of the plan. */
  northDeg: number;
  ceiling: number;
  /** Sides of the home that touch a neighbour or a shared corridor. */
  sharedSides: Side[];
  floors: number;
  unitFloor: number;
  price: { amount: number; currency: string };
  /** Bungalow: ground floor, then upper floor. Flat: one layout. */
  layouts: Omit<Level, "index">[];
};

const room = (id: string, name: string, type: RoomType, x: number, y: number, w: number, d: number): Room =>
  ({ id, name, type, x, y, w, d });
const opening = (kind: Opening["kind"], id: string, x: number, y: number, width: number, main = false): Opening =>
  ({ id, kind, x, y, width, main });

const bungalow: Home = {
  id: "bungalow-ahmedabad",
  kind: "bungalow",
  name: "Garden bungalow",
  place: { name: "Ahmedabad, India", lat: 23.03, lon: 72.56, timezone: "Asia/Kolkata" },
  northDeg: 180,
  ceiling: 3,
  sharedSides: [],
  floors: 2,
  unitFloor: 0,
  price: { amount: 24_500_000, currency: "INR" },
  layouts: [
    {
      name: "Ground floor",
      rooms: [
        room("kitchen", "Kitchen", "kitchen", 0, 0, 4, 4),
        room("dining", "Dining room", "dining", 4, 0, 4, 4),
        room("toilet", "Toilet", "toilet", 8, 0, 2, 2.2),
        room("prayer", "Prayer room", "prayer", 10, 0, 2, 2.2),
        room("stairs", "Stairs", "stairs", 8, 2.2, 4, 1.8),
        room("living", "Living room", "living", 0, 4, 7, 6),
        room("hall", "Hall", "hall", 7, 4, 1.5, 6),
        room("bed", "Bedroom", "bedroom", 8.5, 4, 3.5, 6),
      ],
      openings: [
        opening("door", "main", 7.75, 10, 1.1, true),
        opening("door", "kitchen-dining", 4, 2, 0.9),
        opening("passage", "dining-living", 5.5, 4, 1.4),
        opening("passage", "dining-stairs", 8, 3.1, 1.1),
        opening("door", "toilet-door", 9, 2.2, 0.8),
        opening("door", "prayer-door", 11, 2.2, 0.8),
        opening("passage", "living-hall", 7, 7, 1.4),
        opening("door", "bed-door", 8.5, 5, 0.9),
        opening("window", "kitchen-w", 0, 2, 1.2),
        opening("window", "dining-w", 6, 0, 1.6),
        opening("window", "toilet-w", 9, 0, 0.6),
        opening("window", "prayer-w", 12, 1.1, 0.8),
        opening("window", "living-w1", 0, 7, 2),
        opening("window", "living-w2", 3.5, 10, 2.4),
        opening("window", "bed-w1", 12, 7, 1.8),
        opening("window", "bed-w2", 10.2, 10, 1.4),
      ],
    },
    {
      name: "Upper floor",
      rooms: [
        room("bed2", "Bedroom 2", "bedroom", 0, 0, 4.5, 5),
        room("lounge", "Family lounge", "living", 4.5, 0, 3.5, 5),
        room("bath", "Bathroom", "toilet", 8, 0, 4, 2.2),
        room("stairs", "Stairs", "stairs", 8, 2.2, 4, 1.8),
        room("main-bed", "Main bedroom", "mainBedroom", 0, 5, 5.5, 5),
        room("landing", "Landing", "hall", 5.5, 5, 2.5, 5),
        room("bed3", "Bedroom 3", "bedroom", 8, 4, 4, 6),
      ],
      openings: [
        opening("passage", "lounge-stairs", 8, 3.1, 1.1),
        opening("passage", "lounge-landing", 6.8, 5, 1.4),
        opening("door", "bed2-door", 4.5, 3.8, 0.9),
        opening("door", "main-bed-door", 5.5, 6, 0.9),
        opening("door", "bed3-door", 8, 6, 0.9),
        opening("door", "bath-door", 9, 2.2, 0.8),
        opening("window", "bed2-w1", 0, 2.5, 1.6),
        opening("window", "bed2-w2", 2.2, 0, 1.4),
        opening("window", "lounge-w", 6.2, 0, 1.8),
        opening("window", "bath-w", 10.5, 0, 0.6),
        opening("window", "main-bed-w1", 0, 7.5, 1.8),
        opening("window", "main-bed-w2", 2.7, 10, 1.8),
        opening("window", "landing-w", 6.8, 10, 1.2),
        opening("window", "bed3-w1", 12, 7, 1.8),
        opening("window", "bed3-w2", 10, 10, 1.6),
      ],
    },
  ],
};

const flat: Home = {
  id: "flat-london",
  kind: "flat",
  name: "Riverside flat",
  place: { name: "London, United Kingdom", lat: 51.5055, lon: -0.0754, timezone: "Europe/London" },
  northDeg: 0,
  ceiling: 2.7,
  sharedSides: ["top"],
  floors: 8,
  unitFloor: 4,
  price: { amount: 685_000, currency: "GBP" },
  layouts: [
    {
      name: "Flat",
      rooms: [
        room("kitchen", "Kitchen", "kitchen", 0, 0, 3, 3.6),
        room("bath", "Bathroom", "toilet", 3, 0, 2.2, 2.2),
        room("store", "Store", "store", 3, 2.2, 2.2, 1.4),
        room("hall", "Hall", "hall", 5.2, 0, 1.2, 8),
        room("living", "Living room", "living", 0, 3.6, 5.2, 4.4),
        room("bed2", "Bedroom 2", "bedroom", 6.4, 0, 3.6, 3.6),
        room("main-bed", "Main bedroom", "mainBedroom", 6.4, 3.6, 3.6, 4.4),
      ],
      openings: [
        opening("door", "main", 5.8, 0, 0.95, true),
        opening("door", "kitchen-living", 1.5, 3.6, 0.9),
        opening("door", "bath-door", 5.2, 1.1, 0.8),
        opening("door", "store-door", 5.2, 2.9, 0.8),
        opening("passage", "living-hall", 5.2, 5, 1.2),
        opening("door", "bed2-door", 6.4, 2.8, 0.85),
        opening("door", "main-bed-door", 6.4, 4.4, 0.85),
        opening("window", "kitchen-w", 0, 1.8, 1.2),
        opening("window", "living-w1", 0, 5.8, 1.8),
        opening("window", "living-w2", 2.6, 8, 2.2),
        opening("window", "bed2-w", 10, 1.8, 1.4),
        opening("window", "main-bed-w1", 10, 5.8, 1.6),
        opening("window", "main-bed-w2", 8.2, 8, 1.4),
      ],
    },
  ],
};

export const HOMES: Home[] = [bungalow, flat];
export const findHome = (id: string) => HOMES.find((home) => home.id === id);

/** Floor names and repeated layouts. IDs start with the floor, so they are different on each floor. */
export function buildLevels(home: Home, floors: number): Level[] {
  const count = home.kind === "flat" ? 1 : floors;
  return Array.from({ length: count }, (_, index) => {
    const layout = home.layouts[Math.min(index, home.layouts.length - 1)];
    return {
      index,
      name: home.kind === "flat" ? layout.name : index === 0 ? "Ground floor" : `Floor ${index}`,
      rooms: layout.rooms.map((r) => ({
        ...r,
        id: `${index}-${r.id}`,
        ...(r.partOf && { partOf: `${index}-${r.partOf}` }),
        // A bungalow with one floor has its main bedroom on the ground floor.
        ...(home.kind === "bungalow" && floors === 1 && r.type === "bedroom"
          ? { type: "mainBedroom" as const, name: "Main bedroom" }
          : {}),
      })),
      openings: layout.openings.map((o) => ({ ...o, id: `${index}-${o.id}` })),
      ...(layout.blocks && { blocks: layout.blocks, patches: layout.patches }),
      ...(layout.furniture && { furniture: layout.furniture.map((i) => ({ ...i, id: `${index}-${i.id}`, roomId: `${index}-${i.roomId}` })) }),
    };
  });
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

/** The wall line of one side of a room: where it is, and from where to where it goes. */
export function boundary(r: Room, side: Side) {
  const horizontal = side === "top" || side === "bottom";
  return {
    horizontal,
    at: side === "top" ? r.y : side === "bottom" ? r.y + r.d : side === "left" ? r.x : r.x + r.w,
    from: horizontal ? r.x : r.y,
    to: horizontal ? r.x + r.w : r.y + r.d,
  };
}

/** The side of the room that has this opening, or null. */
export function sideOf(r: Room, o: Opening): Side | null {
  for (const side of SIDES) {
    const b = boundary(r, side);
    const [across, along] = b.horizontal ? [o.y, o.x] : [o.x, o.y];
    if (near(across, b.at) && along > b.from && along < b.to) return side;
  }
  return null;
}

export const roomsAt = (level: Level, o: Opening) => level.rooms.filter((r) => sideOf(r, o));

export type RoomOpening = Opening & { side: Side; toOutside: boolean };

/** All openings of a room. `toOutside` is false for a door to another room or to a shared corridor. */
export function openingsOf(level: Level, r: Room, sharedSides: Side[]): RoomOpening[] {
  return level.openings.flatMap((o) => {
    const side = sideOf(r, o);
    if (!side) return [];
    const inner = level.rooms.some((other) => other.id !== r.id && sideOf(other, o));
    return [{ ...o, side, toOutside: !inner && !sharedSides.includes(side) }];
  });
}

export type Face = { room: Room; side: Side };
/** A straight piece of wall with the same room on each side. `a` is above or left, `b` is below or right. */
export type WallPiece = { horizontal: boolean; at: number; from: number; to: number; a?: Face; b?: Face };

export function wallPieces(level: Level): WallPiece[] {
  const pieces: WallPiece[] = [];
  for (const horizontal of [true, false]) {
    const edges = level.rooms.flatMap((r) =>
      (horizontal ? (["top", "bottom"] as const) : (["left", "right"] as const)).map((side) => ({
        room: r, side, ...boundary(r, side),
      })),
    );
    for (const at of [...new Set(edges.map((e) => e.at.toFixed(2)))].map(Number)) {
      const line = edges.filter((e) => near(e.at, at));
      const cuts = [...new Set(line.flatMap((e) => [e.from, e.to]).map((v) => v.toFixed(2)))].map(Number).sort((p, q) => p - q);
      for (let i = 0; i + 1 < cuts.length; i++) {
        const middle = (cuts[i] + cuts[i + 1]) / 2;
        const touching = line.filter((e) => e.from < middle && e.to > middle);
        if (!touching.length) continue;
        const a = touching.find((e) => e.side === "bottom" || e.side === "right");
        const b = touching.find((e) => e.side === "top" || e.side === "left");
        pieces.push({ horizontal, at, from: cuts[i], to: cuts[i + 1], a, b });
      }
    }
  }
  return pieces;
}

export function homeCentre(level: Level) {
  const x = level.rooms.flatMap((r) => [r.x, r.x + r.w]);
  const y = level.rooms.flatMap((r) => [r.y, r.y + r.d]);
  return {
    x: (Math.min(...x) + Math.max(...x)) / 2,
    y: (Math.min(...y) + Math.max(...y)) / 2,
    w: Math.max(...x) - Math.min(...x),
    d: Math.max(...y) - Math.min(...y),
  };
}

const SIDE_ANGLE: Record<Side, number> = { top: 0, right: 90, bottom: 180, left: 270 };
export const normalise = (deg: number) => ((deg % 360) + 360) % 360;
/** Compass direction that a side of the plan faces. */
export const sideBearing = (side: Side, northDeg: number) => normalise(SIDE_ANGLE[side] + northDeg);
/** Difference between two compass directions, 0 to 180. */
export const angleBetween = (a: number, b: number) => {
  const d = normalise(a - b);
  return d > 180 ? 360 - d : d;
};
