import assert from "node:assert/strict";
import test from "node:test";
import type { Item } from "../F4-F8/fit.ts";
import type { Level } from "../F4-F8/home.ts";
import { designedWalls, placeInWalk } from "./furnish-walk.ts";

const level: Level = {
  index: 0, name: "", rooms: [{ id: "a", name: "Living", type: "living", x: 0, y: 0, w: 4, d: 4 }],
  openings: [{ id: "d", kind: "door", x: 2, y: 4, width: 0.9 }],
};
const item = (part: Partial<Item>): Item =>
  ({ id: "i", type: "sofa", name: "", roomId: "a", x: 2, y: 0.45, w: 2, d: 0.9, h: 0.85, rot: 0, added: false, ...part });
const place = (part: Partial<Item>) => placeInWalk(level, [item(part)], { width: 4, depth: 4 });

test("an item stands in front of its wall, with the middle of the home at zero", () => {
  const [{ x, z, onWall, solids }] = place({});
  assert.ok(Math.abs(x) < 1e-9 && Math.abs(z - (0.45 + 0.12 - 2)) < 1e-9);
  assert.equal(onWall, true);
  assert.ok(Math.abs(solids[0].z1 - (0.12 - 2)) < 1e-9);
});

test("a rug, an item at a door and an item of a room that is gone stop nobody", () => {
  assert.deepEqual(place({ type: "rug" })[0].solids, []);
  assert.equal(place({ y: 3.5 })[0].atDoor, true);
  assert.equal(place({})[0].atDoor, false);
  assert.deepEqual(place({ roomId: "gone" }), []);
});

test("a person looks at the designed wall of the room", () => {
  const at = designedWalls({ ...level, rooms: [{ ...level.rooms[0], id: "0-a" }] }, { rooms: { "0-a": { look: "warm", feature: "right" } }, walls: {} }, { width: 4, depth: 4 });
  assert.deepEqual([...at], [["a", { x: 2, z: 0 }]]);
});
