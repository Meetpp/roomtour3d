import assert from "node:assert/strict";
import test from "node:test";
import type { PlanHome } from "../../api.ts";
import { centreOn, lengthText, parseLength, placeOf, shiftOf, toHome, wallsOf } from "./plan-home.ts";

const home: PlanHome = {
  unit: "ft", sizesKnown: true, wallBlocks: [], furniture: [], wallHeight: 2.7, northDeg: null, address: null, floors: null, unitFloor: null,
  rooms: [
    { id: "a", name: "Living", type: "living", corners: [[1, 1], [5, 1], [5, 4], [1, 4]], printedSize: null, note: null },
    { id: "b", name: "Bed", type: "bedroom", corners: [[5, 1], [8, 1], [8, 4], [5, 4]], printedSize: null, note: "Look" },
  ],
  openings: [{ id: "d", kind: "door", x: 5, y: 2.5, width: 0.9, main: false, note: null }],
};

test("a home from the API becomes a home of the screens", () => {
  const { rooms, wallHeight } = toHome({ id: "p", name: "Plan" }, home);
  assert.equal(wallHeight, 270);
  assert.deepEqual([rooms[0].x, rooms[0].y, rooms[0].width, rooms[0].depth], [0, 0, 400, 300]);
  // The door is on the shared wall, so both rooms have it.
  assert.deepEqual(rooms[0].openings, [{ kind: "door", wall: "east", offset: 105, width: 90, main: false }]);
  assert.deepEqual(rooms[1].openings, [{ kind: "door", wall: "west", offset: 105, width: 90, main: false }]);
  assert.ok(rooms[1].confidence < 0.9 && rooms[0].confidence === 1);
});

test("an opening stays where a person puts it, and inside the wall", () => {
  const room = home.rooms[0];
  const put = { ...home.openings[0], ...centreOn(room, "south", 1, 0.9) };
  const place = placeOf(room, put);
  assert.equal(place?.side, "south");
  assert.ok(Math.abs((place?.offset ?? 0) - 1) < 1e-9);
  assert.deepEqual(centreOn(room, "west", 99, 1), { x: 1, y: 3.5 });
});

test("lengths in feet and in metres", () => {
  assert.equal(lengthText(3.6068, "ft"), "11'10\"");
  assert.equal(lengthText(3.6576, "ft"), "12'0\"");
  assert.equal(lengthText(3.6, "mm"), "3.60 m");
  for (const [text, unit, metres] of [
    ["12'6\"", "ft", 3.81], ["12' 6", "ft", 3.81], ["12-6", "ft", 3.81], ["12.5", "ft", 3.81], ["3.6 m", "ft", 3.6],
    ["4,20", "m", 4.2], ["420 cm", "m", 4.2], ["12'", "m", 3.6576],
  ] as const) {
    assert.ok(Math.abs((parseLength(text, unit) ?? 0) - metres) < 1e-6, text);
  }
  for (const text of ["", "abc", "12'14\"", "-3", "0", "9999"]) assert.equal(parseLength(text, "ft"), null, text);
});

test("a space between rooms that the server added is open, a foyer is not", () => {
  const passage = { id: "p", name: "Passage", type: "hall" as const, corners: [[0, 0], [1, 0], [1, 2], [0, 2]] as [number, number][], printedSize: null, note: "n" };
  const foyer = { ...passage, id: "f", name: "Foyer", printedSize: "11'2\" x 5'9\"" };
  const result = toHome({ id: "x", name: "x" }, { ...home, rooms: [...home.rooms, passage, foyer] });
  assert.deepEqual(result.rooms.map((room) => room.open), [false, false, true, false]);
});

test("walls have names, and keep the number that the API uses", () => {
  const labels = (corners: [number, number][]) => wallsOf({ ...home.rooms[0], corners }).map(({ wall, label }) => `${wall} ${label}`);
  assert.deepEqual(labels([[0, 0], [4, 0], [4, 3], [0, 3]]), ["0 Top", "1 Right", "2 Bottom", "3 Left"]);
  // The other way around, and from a different corner.
  assert.deepEqual(labels([[4, 0], [0, 0], [0, 3], [4, 3]]), ["0 Top", "1 Left", "2 Bottom", "3 Right"]);
  // An L shape: a name that repeats counts from the left or from the top.
  assert.deepEqual(labels([[0, 0], [2, 0], [2, 1], [4, 1], [4, 3], [0, 3]]), ["0 Top 1", "1 Right 1", "2 Top 2", "3 Right 2", "4 Bottom", "5 Left"]);
  // A wall with no length is not in the list, because the API refuses it.
  assert.deepEqual(labels([[0, 0], [0, 0], [4, 0], [4, 3], [0, 3]]), ["1 Top", "2 Right", "3 Bottom", "4 Left"]);
  assert.deepEqual(labels([[0, 0], [4, 0], [0, 3]]), ["0 Top", "1 Slanted", "2 Left"]);
});

test("a part of the plan keeps its place under the pin", () => {
  assert.deepEqual(shiftOf(home, home), [0, 0]);
  // The full plan goes from 1 to 8, and the living room from 1 to 5.
  assert.deepEqual(shiftOf(home, { ...home, rooms: [home.rooms[0]] }), [-1.5, 0]);
});
