import assert from "node:assert/strict";
import test from "node:test";
import type { Room } from "../../sample.ts";
import { innerGaps } from "./gaps.ts";

const room = (id: string, x: number, y: number, width: number, depth: number): Room => ({
  id, name: id, x, y, width, depth, confidence: 1, openings: [],
});

test("a corridor between two rooms gets a floor", () => {
  // Left room, a 100 cm corridor, right room.
  const gaps = innerGaps([room("a", 0, 0, 300, 400), room("b", 400, 0, 300, 400)]);
  assert.deepEqual(gaps, [{ x: 300, y: 0, width: 100, depth: 400 }]);
});

test("an empty corner of the outline stays outside", () => {
  // An L of three rooms. The top right corner touches the edge on two sides.
  const gaps = innerGaps([room("a", 0, 0, 300, 300), room("b", 0, 300, 300, 300), room("c", 300, 300, 300, 300)]);
  assert.deepEqual(gaps, []);
});

test("a strip between a room above and a room below gets a floor", () => {
  // Like the wardrobe strip between a toilet and a bedroom: it touches the outer edge on one side.
  const gaps = innerGaps([room("toilet", 0, 0, 200, 250), room("bed", 0, 300, 340, 400), room("hall", 200, 0, 140, 250)]);
  assert.deepEqual(gaps, [{ x: 0, y: 250, width: 340, depth: 50 }]);
});
