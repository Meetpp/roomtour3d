import assert from "node:assert/strict";
import { test } from "node:test";
import { callsDue, isDue, openLeads } from "./today.ts";

const now = new Date(2026, 11, 26, 10, 0);
const at = (day: number, hour = 9) => ({ call_at: new Date(2026, 11, day, hour).toISOString() });

test("calls of the next 7 days and late calls, the earliest first", () => {
  const late = at(20);
  const lastDayShown = { call_at: new Date(2027, 0, 2, 23, 0).toISOString() };
  const tooFar = { call_at: new Date(2027, 0, 3, 1, 0).toISOString() };
  assert.deepEqual(callsDue([tooFar, lastDayShown, { call_at: null }, late], now), [late, lastDayShown]);
});

test("a call is due today or before", () => {
  assert.equal(isDue(at(26, 23).call_at, now), true);
  assert.equal(isDue(at(25).call_at, now), true);
  assert.equal(isDue(at(27, 0).call_at, now), false);
});

test("open leads are all but the booked ones", () => {
  assert.equal(openLeads({ new: 2, hold: 1, booked: 5 }), 3);
  assert.equal(openLeads({}), 0);
});
