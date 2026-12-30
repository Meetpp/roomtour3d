import assert from "node:assert/strict";
import { test } from "node:test";
import { minutesLeft, sizeOf } from "./format.ts";

test("each clip has the size that YouTube and Instagram want", () => {
  assert.deepEqual(sizeOf("landscape", "best"), { width: 1920, height: 1080 });
  assert.deepEqual(sizeOf("portrait", "best"), { width: 1080, height: 1920 });
  assert.deepEqual(sizeOf("landscape", "photo"), { width: 1280, height: 720 });
  assert.deepEqual(sizeOf("portrait", "photo"), { width: 720, height: 1280 });
  assert.deepEqual(sizeOf("square", "quick"), { width: 1080, height: 1080 });
});

test("the time that is left comes from the time until now", () => {
  assert.equal(minutesLeft(1000, 0), null);
  assert.equal(minutesLeft(60_000, 0.25), 3);
  assert.equal(minutesLeft(60_000, 1), 0);
});
