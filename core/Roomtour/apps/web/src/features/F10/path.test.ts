import assert from "node:assert/strict";
import { test } from "node:test";
import { BODY, type Rect } from "../plan-to-home/parts/three/walk.ts";
import { findWays, measure, smooth } from "./path.ts";

const floors: Rect[] = [{ x1: 0, z1: 0, x2: 4, z2: 4 }, { x1: 4, z1: 0, x2: 8, z2: 4 }];
/** A wall between the two rooms, with a door of 80 cm at the bottom. */
const wall: Rect[] = [{ x1: 3.95, z1: 0, x2: 4.05, z2: 2.8 }, { x1: 3.95, z1: 3.6, x2: 4.05, z2: 4 }];
const from = { x: 1, z: 1 }, to = { x: 7, z: 1 };

test("the way goes through the door and never through a wall", () => {
  const way = findWays(wall, floors)(from, to);
  assert.ok(way);
  const { length, at } = measure(smooth(way));
  assert.ok(length > 6 && length < 10, `${length}`);
  for (let m = 0; m <= length; m += 0.05) {
    const { x, z } = at(m);
    if (Math.abs(x - 4) < 0.05) assert.ok(z > 2.8 + BODY / 2 && z < 3.6 - BODY / 2, `${x} ${z}`);
  }
});

test("a room without a door has no way", () => {
  assert.equal(findWays([{ x1: 3.95, z1: 0, x2: 4.05, z2: 4 }], floors)(from, to), null);
});

test("a start inside furniture moves to a free place near it", () => {
  const sofa = { x1: 0.5, z1: 0.5, x2: 1.5, z2: 1.5 };
  const way = findWays([...wall, sofa], floors)(from, to)!;
  assert.ok(way[0].x > 1.5 || way[0].z > 1.5 || way[0].x < 0.5 || way[0].z < 0.5);
});

test("a way of one place stays there", () => {
  assert.deepEqual(measure([from]).at(3), from);
});
