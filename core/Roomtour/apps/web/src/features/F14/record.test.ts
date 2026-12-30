import assert from "node:assert/strict";
import { test } from "node:test";
import { areaOf, isRectangle, momentText } from "./record.ts";

test("F14: the area of a rectangle and of an L shape", () => {
  assert.equal(areaOf({ corners: [[1, 1], [5, 1], [5, 4], [1, 4]] }), 12);
  assert.equal(areaOf({ corners: [[0, 0], [6, 0], [6, 3], [3, 3], [3, 5], [0, 5]] }), 24);
  assert.equal(isRectangle({ corners: [[1, 1], [5, 1], [5, 4], [1, 4]] }), true);
  assert.equal(isRectangle({ corners: [[0, 0], [6, 0], [6, 3], [3, 3], [3, 5], [0, 5]] }), false);
});

test("F14: the time is in the time zone of the buyer, on every device", () => {
  assert.equal(momentText("2026-12-25T20:00:00Z", "Asia/Kolkata"), "26 Dec 2026, 01:30");
  assert.equal(momentText("2026-12-25T20:00:00Z", "Europe/London"), "25 Dec 2026, 20:00");
});
