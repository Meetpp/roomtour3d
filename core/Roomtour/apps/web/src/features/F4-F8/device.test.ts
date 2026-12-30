import assert from "node:assert/strict";
import test from "node:test";
import { isLowEnd, Pace } from "./device.ts";

const add = (pace: Pace, gap: number, times = 8) => { for (let i = 0; i < times; i++) pace.add(gap); };

test("a value that the browser does not tell is not low-end", () => {
  assert.equal(isLowEnd({}), false);
  assert.equal(isLowEnd({ deviceMemory: 8, hardwareConcurrency: 8, connection: {} }, 17), false);
});

test("little memory, few cores, saving data or slow frames is low-end", () => {
  assert.equal(isLowEnd({ deviceMemory: 4 }), true);
  assert.equal(isLowEnd({ hardwareConcurrency: 4 }), true);
  assert.equal(isLowEnd({ hardwareConcurrency: 16, connection: { saveData: true } }), true);
  assert.equal(isLowEnd({ hardwareConcurrency: 16 }, 60), true);
});

test("one slow frame does not change the points", () => {
  const pace = new Pace();
  add(pace, 17, 7);
  pace.add(400);
  assert.equal(pace.scale, 1);
});

test("slow frames give fewer points, and it stays when that helps", () => {
  const pace = new Pace();
  add(pace, 50);
  assert.equal(pace.scale, 0.6);
  add(pace, 20);
  add(pace, 50);
  assert.equal(pace.scale, 0.6);
  assert.equal(pace.fullMs, 50);
});

test("fewer points that do not help go away and do not come back", () => {
  const pace = new Pace();
  add(pace, 50);
  add(pace, 49);
  assert.equal(pace.scale, 1);
  add(pace, 50);
  assert.equal(pace.scale, 1);
});
