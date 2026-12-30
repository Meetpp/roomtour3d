import assert from "node:assert/strict";
import test from "node:test";
import type { Home, Opening, Room } from "../../sample.ts";
import { BODY, createWalk, moveOnFloor, type Rect } from "./walk.ts";

const floor: Rect[] = [{ x1: -3, x2: 3, z1: -3, z2: 3 }];
/** A wall on x = 0, with a door of 80 cm from z = -0.4 to 0.4. */
const wall: Rect[] = [
  { x1: -0.05, x2: 0.05, z1: -3, z2: -0.4 },
  { x1: -0.05, x2: 0.05, z1: 0.4, z2: 3 },
];

test("a wall stops a person", () => {
  const end = moveOnFloor({ x: -1, z: 2 }, 1.5, 0, wall, floor);
  assert.ok(end.x <= -0.05 - BODY + 1e-9 && end.x > -0.4);
});

test("a door lets a person pass", () => {
  assert.ok(Math.abs(moveOnFloor({ x: -1, z: 0 }, 2, 0, wall, floor).x - 1) < 1e-9);
});

test("a very large step does not jump over a wall, or out of the home", () => {
  assert.ok(moveOnFloor({ x: -1, z: 2 }, 100, 0, wall, floor).x < 0);
  assert.ok(moveOnFloor({ x: 1, z: 0 }, 100, 0, [], floor).x <= 3.02);
});

test("a person slides along a wall", () => {
  const end = moveOnFloor({ x: -1, z: 2 }, 2, -0.5, wall, floor);
  assert.ok(end.x < 0 && Math.abs(end.z - 1.5) < 1e-9);
});

const room = (id: string, x: number, openings: Opening[]): Room => ({
  id, name: id, x, y: 0, width: 300, depth: 300, confidence: 1, openings,
});
const homeOf = (...rooms: Room[]): Home => ({ id: "h", name: "h", source: "h", wallHeight: 270, rooms });

test("the walk goes from room to room, and the room follows", () => {
  // Only room b knows the door. The walk opens the wall of room a too.
  const walk = createWalk(homeOf(room("a", 0, []), room("b", 300, [{ kind: "door", wall: "west", offset: 100, width: 100 }])));
  walk.goTo("a");
  walk.look(-Math.PI / 2 - walk.pose().yaw, 0); // Look to the right of the plan.
  walk.press("KeyW");
  for (let i = 0; i < 20; i++) walk.step(0.1);
  assert.equal(walk.roomId(), "b");
  walk.stop();
  const { x } = walk.pose();
  walk.step(0.1);
  assert.equal(walk.pose().x, x);
  assert.equal(walk.moving(), false);
});

test("the walk starts at the main door and cannot leave through it", () => {
  const main = { kind: "door", wall: "south", offset: 100, width: 100, main: true } as const;
  const walk = createWalk(homeOf(room("living", 0, []), room("entry", 300, [main])));
  assert.equal(walk.roomId(), "entry");
  assert.ok(Math.abs(walk.pose().yaw) < 1e-9); // Away from the door.
  walk.press("KeyS");
  for (let i = 0; i < 20; i++) walk.step(0.25);
  assert.ok(walk.pose().z < 1.5 - BODY);
});

/** Test data only. No screen shows it. */
const testHome: Home = {
  id: "test-1",
  name: "Test home",
  source: "test-plan.pdf",
  wallHeight: 300,
  rooms: [
    {
      id: "living",
      name: "Living room",
      x: 0,
      y: 0,
      width: 520,
      depth: 420,
      confidence: 0.97,
      openings: [
        { kind: "door", wall: "south", offset: 60, width: 90 },
        { kind: "window", wall: "west", offset: 120, width: 180 },
        { kind: "window", wall: "north", offset: 200, width: 160 },
      ],
    },
    {
      id: "kitchen",
      name: "Kitchen",
      x: 520,
      y: 0,
      width: 300,
      depth: 260,
      confidence: 0.93,
      openings: [
        { kind: "door", wall: "west", offset: 80, width: 80 },
        { kind: "window", wall: "east", offset: 60, width: 120 },
      ],
    },
    {
      id: "bed-1",
      name: "Bedroom 1",
      x: 520,
      y: 260,
      width: 300,
      depth: 340,
      confidence: 0.95,
      openings: [
        { kind: "door", wall: "west", offset: 40, width: 85 },
        { kind: "window", wall: "east", offset: 110, width: 150 },
      ],
    },
    {
      id: "bed-2",
      name: "Bedroom 2",
      x: 0,
      y: 420,
      width: 320,
      depth: 300,
      confidence: 0.88,
      openings: [
        { kind: "door", wall: "north", offset: 40, width: 85 },
        { kind: "window", wall: "south", offset: 90, width: 150 },
      ],
    },
    {
      id: "bath",
      name: "Bathroom",
      x: 320,
      y: 420,
      width: 200,
      depth: 300,
      confidence: 0.71,
      openings: [{ kind: "door", wall: "north", offset: 60, width: 70 }],
    },
  ],
};

test("the test home starts in the living room", () => {
  assert.equal(createWalk(testHome).roomId(), "living");
});

test("a person can walk to every room of the test home", () => {
  const walk = createWalk(testHome);
  const rect = ({ position: [x, , z], size: [w, , d] }: { position: number[]; size: number[] }) => ({
    x1: x - w / 2, x2: x + w / 2, z1: z - d / 2, z2: z + d / 2,
  });
  const solids = walk.model.rooms.flatMap((r) => r.walls.filter((w) => w.position[1] - w.size[1] / 2 < 1.8).map(rect));
  const floors = walk.model.rooms.map((r) => rect(r.floor));
  const todo = [{ x: walk.pose().x, z: walk.pose().z }];
  const seen = new Set<string>();
  const reached = new Set<string>();
  while (todo.length) {
    const at = todo.pop()!;
    const key = `${Math.round(at.x * 10)},${Math.round(at.z * 10)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const r of walk.model.rooms) {
      const f = rect(r.floor);
      if (at.x > f.x1 && at.x < f.x2 && at.z > f.z1 && at.z < f.z2) reached.add(r.id);
    }
    for (const [dx, dz] of [[0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]]) todo.push(moveOnFloor(at, dx, dz, solids, floors));
  }
  assert.equal(reached.size, testHome.rooms.length);
});

test("furniture stops a person, and nobody stands in it", () => {
  const walk = createWalk(homeOf(room("a", 0, [])));
  const { x, z } = walk.pose();
  const sofa: Rect = { x1: x - 0.6, x2: x + 0.6, z1: z - 0.4, z2: z + 0.4 };
  const inSofa = () => {
    const at = walk.pose();
    return at.x > sofa.x1 && at.x < sofa.x2 && at.z > sofa.z1 && at.z < sofa.z2;
  };
  walk.furnish({ solids: [sofa] });
  assert.equal(inSofa(), false);
  for (const key of ["KeyW", "KeyA", "KeyS", "KeyD"]) {
    walk.press(key);
    for (let i = 0; i < 20; i++) { walk.step(0.1); assert.equal(inSofa(), false); }
    walk.stop();
  }
  walk.goTo("a");
  assert.equal(inSofa(), false);
});

test("in a room with furniture, a person arrives at the door and looks at it", () => {
  const walk = createWalk(homeOf(room("a", 0, []), room("b", 300, [{ kind: "door", wall: "west", offset: 100, width: 100 }])));
  walk.furnish({ solids: [{ x1: 2, x2: 2.8, z1: -0.5, z2: 0.5 }] });
  walk.goTo("b");
  const { x, z, yaw } = walk.pose();
  assert.ok(x > 0 && x < 1 && Math.abs(z) < 0.3);
  assert.ok(-Math.sin(yaw) > 0.95); // To the right of the plan.
});

test("a person looks at the designed wall, and not at the back of a wardrobe", () => {
  const walk = createWalk(homeOf(room("a", 0, [])));
  const designed = new Map([["a", { x: 0, z: -1.5 }]]);
  walk.furnish({ solids: [], designed });
  walk.goTo("a");
  assert.ok(walk.pose().z > 0.5 && Math.abs(walk.pose().yaw) < 1e-9);
  // An item that stops nobody is still no place to stand.
  const bed: Rect = { x1: -0.8, x2: 0.8, z1: -0.5, z2: 1.2 };
  walk.furnish({ solids: [], free: [bed], designed });
  walk.goTo("a");
  const { x, z } = walk.pose();
  assert.ok(x < bed.x1 || x > bed.x2 || z < bed.z1 || z > bed.z2);
});
