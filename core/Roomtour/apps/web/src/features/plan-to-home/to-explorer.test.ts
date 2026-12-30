import assert from "node:assert/strict";
import test from "node:test";
import type { PlanHome } from "../../api.ts";
import { buildLevels, openingsOf, sideOf, wholeRooms } from "../F4-F8/home.ts";
import { basicFurniture } from "../F4-F8/fit.ts";
import { applyLook } from "../F4-F8/looks.ts";
import { PLACE_UNTIL_SET, toExplorerHome } from "./to-explorer.ts";

const home: PlanHome = {
  unit: "ft", sizesKnown: true, wallBlocks: [], furniture: [], wallHeight: 2.7, northDeg: null, address: null, floors: 8, unitFloor: 3,
  rooms: [
    { id: "a", name: "Living", type: "living", corners: [[1, 1], [5, 1], [5, 4], [1, 4]], printedSize: null, note: null },
    { id: "b", name: "Balcony", type: "balcony", corners: [[5, 1], [7, 1], [7, 4], [5, 4]], printedSize: null, note: null },
  ],
  openings: [
    { id: "d", kind: "door", x: 5, y: 2.5, width: 0.9, main: false, note: null },
    { id: "w", kind: "window", x: 3, y: 1, width: 1.2, main: false, note: null },
  ],
};

test("a plan opens in the viewer of the sample homes", () => {
  const result = toExplorerHome({ id: "p", name: "My plan" }, home);
  assert.equal(result.kind, "flat");
  assert.deepEqual([result.floors, result.unitFloor, result.ceiling, result.northDeg], [8, 3, 2.7, 0]);
  assert.deepEqual(result.place, PLACE_UNTIL_SET);
  assert.equal(result.price.amount, 0);
  const [level] = buildLevels(result, result.floors);
  // Moved to the top left, and a balcony becomes a hall.
  assert.deepEqual(level.rooms.map((r) => [r.type, r.x, r.y, r.w, r.d]), [["living", 0, 0, 4, 3], ["hall", 4, 0, 2, 3]]);
  // Each opening still sits on a wall of a room.
  for (const opening of level.openings) assert.ok(level.rooms.some((r) => sideOf(r, opening)), opening.id);
});

test("a set address gives the sun its place", () => {
  const address = { name: "Wakad, Pune", lat: 18.6, lon: 73.76, timezone: null };
  assert.deepEqual(toExplorerHome({ id: "p", name: "x" }, { ...home, address }).place, { ...address, timezone: "Asia/Kolkata" });
});

test("a passage has no wall above it, and a balcony is open to the sun", () => {
  const passage = { id: "p", kind: "passage" as const, x: 5, y: 2.5, width: 3, main: false, note: null };
  const [level] = buildLevels(toExplorerHome({ id: "p", name: "x" }, { ...home, openings: [passage] }), 1);
  assert.equal(level.openings.find((o) => o.kind === "passage")?.open, true);
  const balcony = level.rooms.find((r) => r.balcony)!;
  const sides = openingsOf(level, balcony, []).filter((o) => o.kind === "window" && o.toOutside).map((o) => o.side);
  assert.deepEqual(sides.sort(), ["bottom", "right", "top"]);
});

test("an L-shaped room does not cover the room in its corner", () => {
  const rooms: PlanHome["rooms"] = [
    { id: "l", name: "Living", type: "living", corners: [[0, 0], [6, 0], [6, 3], [4, 3], [4, 6], [0, 6]], printedSize: null, note: null },
    { id: "b", name: "Bath", type: "toilet", corners: [[4, 3], [6, 3], [6, 6], [4, 6]], printedSize: null, note: null },
  ];
  const openings: PlanHome["openings"] = [{ id: "w", kind: "window", x: 6, y: 1.5, width: 1.2, main: false, note: null }];
  const [level] = buildLevels(toExplorerHome({ id: "p", name: "x" }, { ...home, rooms, openings }), 1);
  assert.deepEqual(level.rooms.map((r) => [r.name, r.x, r.y, r.w, r.d]), [["Living", 0, 0, 4, 6], ["Living", 4, 0, 2, 3], ["Bath", 4, 3, 2, 3]]);
  assert.deepEqual(wholeRooms(level).map(({ room, parts }) => [room.name, parts.length]), [["Living", 2], ["Bath", 1]]);
  // The parts are one open space, and the window sits on the second part.
  assert.ok(level.openings.some((o) => o.open && o.x === 4 && o.width === 3));
  assert.ok(sideOf(level.rooms[1], level.openings.find((o) => o.kind === "window")!));
});

test("a hall to sit and to eat in gets a sofa and a dining table", () => {
  const hall = { ...home.rooms[0], name: "HALL/DINING", type: "dining" as const, corners: [[0, 0], [6.6, 0], [6.6, 4.4], [0, 4.4]] as [number, number][] };
  const typesOf = (name: string) => {
    const levels = buildLevels(toExplorerHome({ id: "p", name: "x" }, { ...home, rooms: [{ ...hall, name }], openings: [] }), 1), [level] = levels;
    return applyLook(level, level.rooms[0], basicFurniture(levels, 2.7, String), 2.7, "warm", String).items.map((i) => i.type);
  };
  for (const type of ["sofa", "rug", "diningTable"] as const) assert.ok(typesOf("HALL/DINING").includes(type), type);
  assert.ok(!typesOf("DINING").includes("sofa"));
});
