/**
 * Walking through a home: where a person can go, and what stops them. No React and no
 * Three.js here, so a test can run it. Metres, on the floor of the scene (x and z).
 */

import type { Home, Opening, Room } from "../../sample";
import { buildHome, type Box, type HomeModel } from "./geometry.ts";

/** A flat box on the floor. */
export type Rect = { x1: number; z1: number; x2: number; z2: number };
export type Spot = { x: number; z: number };
/** What stands in the home. `free` are items that a person can walk through, because they are in front of a door. */
export type Furnishing = {
  solids: Rect[];
  free?: Rect[];
  /** Items that hide the wall behind them. */
  tall?: Rect[];
  /** The middle of the designed wall of each room. */
  designed?: Map<string, Spot>;
};

/** Half the width of a person. A door of 60 cm still lets them pass. */
export const BODY = 0.18;
/** Shorter than a wall is thick, so a slow frame can never jump a person over a wall. */
const LONGEST_STEP = 0.05;
/** A step ignores a long pause, for example when the browser tab was away. */
const LONGEST_TIME = 0.25;
/** Metres and radians in one second. */
export const SPEED = 1.8;
export const TURN_SPEED = 1.7;
/** Do not let a person look past straight up or straight down. */
const MAX_PITCH = Math.PI / 2 - 0.08;
/** A wall part that starts above this is over the head: the strip over a door. */
export const HEAD = 1.8;
/** Plans round to whole centimetres, so two floors can be a hair apart. */
const SEAM = 0.02;

const rect = ({ position, size }: Box): Rect => ({
  x1: position[0] - size[0] / 2,
  x2: position[0] + size[0] / 2,
  z1: position[2] - size[2] / 2,
  z2: position[2] + size[2] / 2,
});

const within = (r: Rect, { x, z }: Spot, margin: number) =>
  x > r.x1 - margin && x < r.x2 + margin && z > r.z1 - margin && z < r.z2 + margin;

/**
 * Moves a person, and slides them along a wall that is in the way. `solids` stop them, and
 * their middle always stays on one of the `floors`, so nobody walks out of the home.
 */
export function moveOnFloor(from: Spot, dx: number, dz: number, solids: Rect[], floors: Rect[]): Spot {
  // Something that already touches the person must not hold them in place.
  const around = solids.filter((solid) => !within(solid, from, BODY));
  const free = (spot: Spot) =>
    !around.some((solid) => within(solid, spot, BODY)) && floors.some((floor) => within(floor, spot, SEAM));

  const steps = Math.ceil(Math.hypot(dx, dz) / LONGEST_STEP);
  let { x, z } = from;
  for (let i = 0; i < steps; i++) {
    if (free({ x: x + dx / steps, z })) x += dx / steps;
    if (free({ x, z: z + dz / steps })) z += dz / steps;
  }
  return { x, z };
}

const OPPOSITE = { north: "south", south: "north", east: "west", west: "east" } as const;
/** Two walls this near to each other are the two sides of one wall. Centimetres. */
const SAME_WALL = 20;

/** The line of a wall, and where the wall starts on it. */
function lineOf(room: Room, wall: Opening["wall"]) {
  if (wall === "north" || wall === "south") {
    return { at: wall === "north" ? room.y : room.y + room.depth, start: room.x, length: room.width };
  }
  return { at: wall === "west" ? room.x : room.x + room.width, start: room.y, length: room.depth };
}

/**
 * Each room draws its own walls, and a plan can give a door to only one of the two rooms.
 * This cuts the same hole in the wall of the neighbour, so a person can walk through.
 */
export function openBothSides(home: Home): Home {
  return {
    ...home,
    rooms: home.rooms.map((room) => {
      const openings = room.openings.map((opening) => ({ ...opening }));
      for (const other of home.rooms) {
        if (other === room) continue;
        for (const door of other.openings) {
          if (door.kind === "window") continue;
          const wall = OPPOSITE[door.wall];
          const mine = lineOf(room, wall);
          const theirs = lineOf(other, door.wall);
          if (Math.abs(mine.at - theirs.at) > SAME_WALL) continue;
          const from = Math.max(0, theirs.start + door.offset - mine.start);
          const to = Math.min(mine.length, theirs.start + door.offset + door.width - mine.start);
          if (to - from < 30) continue;
          const same = openings.find(
            (o) => o.wall === wall && o.kind !== "window" && o.offset < to && o.offset + o.width > from
          );
          if (same) {
            const end = Math.max(same.offset + same.width, to);
            same.offset = Math.min(same.offset, from);
            same.width = end - same.offset;
          } else {
            openings.push({ kind: door.kind, wall, offset: from, width: to - from });
          }
        }
      }
      return { ...room, openings };
    }),
  };
}

const DIRECTION = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] } as const;

/** The middle of an opening in the scene, and the direction from the room to the other side. */
function doorway(model: HomeModel, room: Room, opening: Opening) {
  const line = lineOf(room, opening.wall);
  const along = (line.start + opening.offset + opening.width / 2) / 100;
  const [dx, dz] = DIRECTION[opening.wall];
  const x = (dx === 0 ? along : line.at / 100) - model.width / 2;
  const z = (dx === 0 ? line.at / 100 : along) - model.depth / 2;
  return { x, z, dx, dz };
}

export type Walk = ReturnType<typeof createWalk>;

/** One walk. It starts at the main door, or in the start room. It holds the position, the held keys and the joystick. It changes without a React render. */
export function createWalk(source: Home, startRoomId = source.rooms[0].id) {
  const home = openBothSides(source);
  const built = buildHome(home);
  const floors = [...built.rooms.map((room) => rect(room.floor)), ...built.gaps.map(rect)];
  const onFloor = (spot: Spot) => floors.some((floor) => within(floor, spot, SEAM));

  // A door inside the home stands open. A door to the outside stays shut.
  const shut = built.rooms.flatMap((room, i) =>
    home.rooms[i].openings
      .filter((opening) => opening.kind === "door")
      .map((opening) => ({ room, opening, way: doorway(built, home.rooms[i], opening) }))
      .filter(({ way }) => !onFloor({ x: way.x + way.dx * 0.3, z: way.z + way.dz * 0.3 }))
  );
  const isShut = (box: Box) => shut.some(({ way }) => within(rect(box), way, 0.1));
  const model: HomeModel = {
    ...built,
    rooms: built.rooms.map((room) => ({
      ...room,
      panes: room.panes.filter((pane) => pane.kind !== "door" || isShut(pane.box)),
    })),
  };
  const walls = model.rooms.flatMap((room) => [
    ...room.walls.filter((wall) => wall.position[1] - wall.size[1] / 2 < HEAD).map(rect),
    ...room.panes.filter((pane) => pane.kind === "door").map((pane) => rect(pane.box)),
  ]);

  /** The walls, and the furniture when it is there. */
  let solids = walls;
  let furnishing: Furnishing = { solids: [] };
  const furniture = () => [...furnishing.solids, ...(furnishing.free ?? [])];

  /** The place nearest to `spot`, on the way to the middle of the room, where a person fits. */
  function clearSpot(spot: Spot, middle: Spot): Spot {
    const taken = [...solids, ...(furnishing.free ?? [])];
    const free = (at: Spot) => onFloor(at) && !taken.some((one) => within(one, at, BODY));
    for (let t = 0; t < 1; t += 0.1) {
      const at = { x: spot.x + (middle.x - spot.x) * t, z: spot.z + (middle.z - spot.z) * t };
      if (free(at)) return at;
    }
    // Furniture can fill the way to the middle. Look around it, in larger and larger circles.
    const room = model.rooms.find((one) => within(rect(one.floor), middle, 0));
    for (let far = 0.1; far < 4; far += 0.1) {
      for (let turn = 0; turn < 16; turn++) {
        const angle = (turn * Math.PI) / 8;
        const at = { x: spot.x + Math.cos(angle) * far, z: spot.z + Math.sin(angle) * far };
        if (room && within(rect(room.floor), at, 0) && free(at)) return at;
      }
    }
    return middle;
  }

  function placeIn(roomId: string) {
    const room = model.rooms.find((one) => one.id === roomId) ?? model.rooms[0];
    const inside = furniture()
      .map((item) => ({ x: (item.x1 + item.x2) / 2, z: (item.z1 + item.z2) / 2 }))
      .filter((item) => within(rect(room.floor), item, 0));
    const wall = furnishing.designed?.get(room.id);
    if (wall || inside.length) {
      // Stand in the door that is furthest from the designed wall or the furniture, and look at it, as a person who comes in.
      const sum = inside.reduce((a, b) => ({ x: a.x + b.x, z: a.z + b.z }), { x: 0, z: 0 });
      const to = wall ?? { x: sum.x / inside.length, z: sum.z / inside.length };
      const source = home.rooms.find((one) => one.id === room.id)!;
      const far = ({ x, z }: Spot) => Math.hypot(x - to.x, z - to.z);
      const ways = source.openings
        .filter((opening) => opening.kind !== "window")
        .map((opening) => doorway(built, source, opening))
        .map(({ x, z, dx, dz }) => ({ x: x - dx * 0.4, z: z - dz * 0.4 }))
        .sort((a, b) => far(b) - far(a));
      // With each door beside the designed wall, stand on the other side of the room.
      const middle = { x: room.centre[0], z: room.centre[2] };
      const across = { x: to.x + (middle.x - to.x) * 1.7, z: to.z + (middle.z - to.z) * 1.7 };
      const good = wall ? [...ways.filter((way) => far(way) >= far(middle) * 1.4), across] : ways;
      // A wardrobe beside the person must not hide the room.
      const clear = (spot: Spot) => !furnishing.tall?.some((item) =>
        Array.from({ length: 18 }, (_, i) => i / 20).some((t) => within(item, { x: spot.x + (to.x - spot.x) * t, z: spot.z + (to.z - spot.z) * t }, 0.35)));
      const start = good.find(clear) ?? good[0];
      if (start) {
        const at = clearSpot(start, { x: room.centre[0], z: room.centre[2] });
        // In a small room the things are close and low, so look down more.
        return { ...at, yaw: Math.atan2(at.x - to.x, at.z - to.z), pitch: -Math.min(0.5, Math.max(0.12, Math.atan(0.6 / far(at)))) };
      }
    }
    const spot = clearSpot({ x: room.eye[0], z: room.eye[2] }, { x: room.centre[0], z: room.centre[2] });
    return { ...spot, yaw: room.yaw, pitch: 0 };
  }

  /** The door that the plan marks as main, or the only door that leads outside. */
  function mainDoor() {
    for (const [i, room] of home.rooms.entries()) {
      const marked = room.openings.find((o) => o.main);
      if (marked) return { room: model.rooms[i], way: doorway(built, room, marked) };
    }
    return shut.length === 1 ? shut[0] : null;
  }

  const held = new Set<string>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((tell) => tell());
  let stick = { x: 0, y: 0 };
  let gliding = false;

  let roomId = startRoomId;
  let pose = placeIn(roomId);
  const door = mainDoor();
  if (door) {
    const { room, way } = door;
    roomId = room.id;
    pose = {
      ...clearSpot({ x: way.x - way.dx * 0.6, z: way.z - way.dz * 0.6 }, { x: room.centre[0], z: room.centre[2] }),
      // Into the home, with the door behind them.
      yaw: Math.atan2(way.dx, way.dz),
      pitch: 0,
    };
  }

  const on = (...codes: string[]) => (codes.some((code) => held.has(code)) ? 1 : 0);
  const wish = () => ({
    ahead: on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown") + stick.y,
    side: on("KeyD") - on("KeyA") + stick.x,
    turn: on("ArrowLeft") - on("ArrowRight"),
  });

  return {
    home,
    model,
    pose: () => pose,
    roomId: () => roomId,
    gliding: () => gliding,
    /** The camera reached the room that the person selected. */
    arrived() {
      gliding = false;
    },
    moving() {
      const { ahead, side, turn } = wish();
      return ahead !== 0 || side !== 0 || turn !== 0;
    },
    press(code: string) {
      if (held.has(code)) return;
      held.add(code);
      changed();
    },
    release(code: string) {
      held.delete(code);
    },
    /** The joystick, from -1 to 1. y is forward. */
    push(x: number, y: number) {
      stick = { x, y };
      changed();
    },
    stop() {
      held.clear();
      stick = { x: 0, y: 0 };
    },
    look(yaw: number, pitch: number) {
      pose = {
        ...pose,
        yaw: pose.yaw + yaw,
        pitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pose.pitch + pitch)),
      };
      changed();
    },
    /** Furniture stops a person like a wall. It can arrive after the walk starts. */
    furnish(all: Furnishing) {
      furnishing = all;
      solids = [...walls, ...all.solids];
      const room = model.rooms.find((one) => one.id === roomId) ?? model.rooms[0];
      // Nobody stands in a sofa.
      if (furniture().some((item) => within(item, pose, BODY))) pose = { ...pose, ...clearSpot(pose, { x: room.centre[0], z: room.centre[2] }) };
      changed();
    },
    goTo(id: string) {
      roomId = id;
      pose = placeIn(id);
      gliding = true;
      changed();
    },
    /** Moves the person for this many seconds. */
    step(seconds: number) {
      const time = Math.min(Math.max(seconds, 0), LONGEST_TIME);
      const { ahead, side, turn } = wish();
      if (time === 0 || (!ahead && !side && !turn)) return;
      const yaw = pose.yaw + turn * TURN_SPEED * time;
      // Two keys at once are not faster than one.
      const reach = (SPEED * time) / Math.max(1, Math.hypot(ahead, side));
      const dx = (-Math.sin(yaw) * ahead + Math.cos(yaw) * side) * reach;
      const dz = (-Math.cos(yaw) * ahead - Math.sin(yaw) * side) * reach;
      pose = { ...pose, ...moveOnFloor(pose, dx, dz, solids, floors), yaw };
      // Between two rooms the last room stays.
      const here = model.rooms.find((room) => within(rect(room.floor), pose, 0));
      if (here) roomId = here.id;
      changed();
    },
    onChange(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
