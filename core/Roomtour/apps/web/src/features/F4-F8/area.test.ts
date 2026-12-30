import assert from "node:assert/strict";
import test from "node:test";
import { overlaps, standsBetween, toAround, toRing, type Spot } from "./area.ts";

const square = (x: number, z: number, half: number): Spot[] => [[x - half, z - half], [x + half, z - half], [x + half, z + half], [x - half, z + half]];

test("the map turns with the plan", () => {
  const area = { buildings: [{ points: [[0, 50], [10, 50], [10, 60], [0, 50]] as [number, number][], height: 19, heightKnown: true }], roads: [], someHeightsUnknown: false };
  const first = (northDeg: number) => toAround(area, northDeg).buildings[0].ring[0].map((v) => Math.round(v) + 0);
  // The top of the plan is north: a building in the north is above the plan.
  assert.deepEqual(first(0), [0, -50]);
  // The top of the plan is east: north is on the left.
  assert.deepEqual(first(90), [-50, 0]);
  // The last point of the map is the first one again.
  assert.equal(toAround(area, 0).buildings[0].ring.length, 3);
});

test("only roads to drive or walk on stay", () => {
  const road = (name: string) => ({ points: [[0, 0], [9, 9]] as [number, number][], class: name });
  const { roads } = toAround({ buildings: [], roads: ["primary", "service", "path", "rail"].map(road), someHeightsUnknown: false }, 0);
  assert.deepEqual(roads.map((r) => r.kind), ["street", "lane", "path"]);
});

test("a building on the plot of the home is found", () => {
  const home = square(0, 0, 6);
  assert.ok(overlaps(square(8, 0, 4), home));
  assert.ok(overlaps(square(0, 0, 40), home));
  assert.ok(overlaps(square(0, 0, 1), home));
  assert.ok(!overlaps(square(20, 0, 4), home));
  assert.equal(toRing([10, 0], home), 4);
});

test("a building hides the home only when it is high enough", () => {
  const block = square(20, 0, 4), from = { x: 60, y: 30, z: 0 }, to = { x: 0, y: 0, z: 0 };
  assert.ok(standsBetween(block, 19, from, to));
  assert.ok(!standsBetween(block, 5, from, to));
  assert.ok(!standsBetween(square(20, 30, 4), 19, from, to));
});
