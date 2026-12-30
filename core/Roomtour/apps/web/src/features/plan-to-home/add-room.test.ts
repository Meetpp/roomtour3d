import assert from "node:assert/strict";
import test from "node:test";
import type { PlanHome } from "../../api.ts";
import { typeOfName, withRoom } from "./add-room.ts";

const room = (id: string, corners: [number, number][]): PlanHome["rooms"][number] => ({ id, name: id, type: "bedroom", corners, printedSize: null, note: null });
const home: PlanHome = {
  unit: "m", sizesKnown: true, wallBlocks: [], furniture: [], wallHeight: 2.7, northDeg: null, address: null, floors: null, unitFloor: null, openings: [],
  rooms: [room("room-1", [[0, 0], [3, 0], [3, 3], [0, 3]]), room("room-3", [[0, 3], [2, 3], [2, 5], [0, 5]])],
};
const living = { name: "Living", type: "living" as const, beside: "room-1", width: 4, depth: 5 };

test("a new room shares the wall of the room beside it and gets a free id", () => {
  const added = withRoom(home, { ...living, side: "east" })!.rooms[2];
  assert.equal(added.id, "room-4");
  assert.deepEqual(added.corners, [[3, 0], [7, 0], [7, 5], [3, 5]]);
  assert.deepEqual(withRoom(home, { ...living, side: "north" })!.rooms[2].corners[0], [0, -5]);
});

test("a new room slides to the free end of the wall, and never covers a room", () => {
  // Below room 1 only the last metre is free.
  assert.deepEqual(withRoom(home, { ...living, side: "south", width: 1, depth: 2 })!.rooms[2].corners[0], [2, 3]);
  assert.equal(withRoom(home, { ...living, side: "south" }), null);
});

test("the corner of an L shape is free", () => {
  const shape = { ...home, rooms: [room("l", [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]]), room("b", [[2, 4], [4, 4], [4, 6], [2, 6]])] };
  assert.ok(withRoom(shape, { ...living, beside: "b", side: "north", width: 2, depth: 2 }));
});

test("the name of a room tells its type", () => {
  assert.deepEqual(["Bathroom", "Master Bedroom", "Bedroom 2", "Living and kitchen", "Room 2"].map(typeOfName), ["toilet", "mainBedroom", "bedroom", "living", null]);
});
