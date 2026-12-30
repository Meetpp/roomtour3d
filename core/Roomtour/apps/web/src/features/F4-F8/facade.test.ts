import assert from "node:assert/strict";
import test from "node:test";
import { buildingOf, outerPieces } from "./facade.ts";
import type { Home, Level } from "./home.ts";

const level = { rooms: [{ x: 0, y: 0, w: 6, d: 8 }] } as unknown as Level;
const flat = (floors: number) => ({ kind: "flat", floors }) as Home;

test("a flat shows all the floors of its building, and stays at height 0", () => {
  const { storeys, bottom, top } = buildingOf(flat(12), [level], 4, 3);
  assert.equal(storeys.length, 12);
  assert.deepEqual(storeys.filter((s) => s.here).map((s) => s.y), [0]);
  assert.ok(bottom < -12 && top > 24);
  // A person can say floor 8 of 8.
  assert.equal(buildingOf(flat(8), [level], 8, 3).storeys.length, 9);
});

test("a house shows each of its own floors", () => {
  const { storeys } = buildingOf({ kind: "bungalow", floors: 2 } as Home, [level, level], 0, 3);
  assert.deepEqual(storeys.map((s) => [s.y, s.here]), [[0, false], [3, false]]);
});

test("a narrow space between two rooms is not outside", () => {
  const rooms = [{ id: "a", x: 0, y: 0, w: 4, d: 4 }, { id: "b", x: 4.2, y: 0, w: 4, d: 4 }];
  const upright = outerPieces({ rooms, openings: [] } as unknown as Level).filter((p) => !p.horizontal).map((p) => p.at);
  assert.deepEqual(upright.sort(), [0, 8.2]);
});

test("the wall behind a balcony shows, and the balcony has its own edge", () => {
  const rooms = [{ id: "a", x: 0, y: 0, w: 4, d: 4 }, { id: "b", x: 4, y: 0, w: 1.5, d: 4, balcony: true }];
  const upright = outerPieces({ rooms, openings: [] } as unknown as Level).filter((p) => !p.horizontal);
  assert.deepEqual(upright.map((p) => [p.at, p.face.room.id]), [[0, "a"], [4, "a"], [5.5, "b"]]);
});
