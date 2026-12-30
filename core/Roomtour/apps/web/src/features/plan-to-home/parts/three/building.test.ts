import assert from "node:assert/strict";
import test from "node:test";
import type { PlanHome, PlanRoom } from "@/api";
import { floorName, floorParts, levelsOf, toSun, withoutTerraces } from "./building.ts";
import { buildHome } from "./geometry.ts";

test("floor 0 is the ground floor, and the building always holds the home", () => {
  assert.equal(levelsOf(8, 0), 8);
  assert.equal(levelsOf(8, 7), 8);
  assert.equal(levelsOf(8, 8), 9);
  assert.equal(levelsOf(1, null), 1);
  assert.equal(levelsOf(65, 30), 65);
  assert.deepEqual([floorName(0), floorName(3)], ["Ground floor", "Floor 3"]);
});

test("a large terrace is on one floor only, so the stack leaves it out", () => {
  const room = (id: string, type: PlanRoom["type"], size: number): PlanRoom =>
    ({ id, name: id, type, corners: [[0, 0], [size, 0], [size, size], [0, size]], printedSize: null, note: null });
  const home = (...rooms: PlanRoom[]) => ({ rooms }) as PlanHome;
  const left = withoutTerraces(home(room("hall", "hall", 9), room("balcony", "balcony", 2), room("terrace", "balcony", 9)));
  assert.deepEqual(left.rooms.map(({ id }) => id), ["hall", "balcony"]);
  assert.equal(withoutTerraces(home(room("terrace", "balcony", 9))).rooms.length, 1);
});

test("a balcony is a slab with a railing, and not a block of wall", () => {
  const room = (id: string, x: number) => ({ id, name: id, x, y: 0, width: 300, depth: 300, confidence: 1, openings: [] });
  const model = buildHome({ id: "h", name: "h", source: "h", wallHeight: 270, rooms: [room("living", 0), room("balcony", 300)] });
  const count = (balconies: string[]) => Object.fromEntries(floorParts(model, balconies).map(({ look, boxes }) => [look, boxes.length]));
  assert.deepEqual(count([]), { wall: 2, slab: 2, frame: 0, glass: 0, rail: 0 });
  assert.deepEqual(count(["balcony"]), { wall: 1, slab: 2, frame: 0, glass: 4, rail: 4 });
});

test("the sun in the east is on the right of a plan with north at the top", () => {
  const near = (a: number[], b: number[]) => a.forEach((value, i) => assert.ok(Math.abs(value - b[i]) < 1e-9));
  near(toSun({ azimuth: 90, altitude: 0 }), [1, 0, 0]);
  // The top of the plan points to the east, so the sun is at the top.
  near(toSun({ azimuth: 90, altitude: 0 }, 90), [0, 0, -1]);
});
