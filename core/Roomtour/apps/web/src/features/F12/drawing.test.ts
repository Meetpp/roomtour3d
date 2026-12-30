import assert from "node:assert/strict";
import { test } from "node:test";
import { homeBounds, type Home } from "../plan-to-home/sample.ts";
import { sameScale } from "./drawing.ts";

/** A home of one room, in cm. */
const homeOf = (width: number, depth: number) =>
  ({ rooms: [{ x: 0, y: 0, width, depth }] }) as unknown as Home;

/** "min(80%, 20rem)": the part of the column, and the most that the drawing gets. */
const read = (width: string) => {
  const [, part, most] = width.match(/^min\(([\d.]+)%, ([\d.]+)rem\)$/)!;
  return { part: Number(part), most: Number(most) };
};
/** The drawing has a white edge of 40 cm on each side. */
const lengthOf = (home: Home) => homeBounds(home).width + 80;
const heightOf = (home: Home, width: string) => (read(width).most * (homeBounds(home).depth + 80)) / lengthOf(home);

const small = homeOf(600, 1500);
const large = homeOf(1200, 700);

test("1 metre has the same length in both drawings", () => {
  const [first, second] = sameScale([small, large]).map(read);
  assert.ok(Math.abs(first.part / lengthOf(small) - second.part / lengthOf(large)) < 1e-4);
  assert.ok(Math.abs(first.most / lengthOf(small) - second.most / lengthOf(large)) < 1e-4);
});

test("the wider home gets the full column, and no drawing is higher than 24rem", () => {
  const widths = sameScale([small, large]);
  assert.equal(read(widths[1]).part, 100);
  assert.ok(Math.abs(heightOf(small, widths[0]) - 24) < 0.01, `${heightOf(small, widths[0])}`);
  assert.ok(heightOf(large, widths[1]) < 24);
});

test("a unit without a plan does not change the other drawing", () => {
  assert.deepEqual(sameScale([null, large]), ["", sameScale([large])[0]]);
  assert.deepEqual(sameScale([null, null]), ["", ""]);
});
