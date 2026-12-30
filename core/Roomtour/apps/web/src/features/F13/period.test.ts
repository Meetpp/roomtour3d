import assert from "node:assert/strict";
import { test } from "node:test";
import { addressOf, readView, startOf } from "./period.ts";

test("a period starts at midnight and includes today", () => {
  const now = new Date(2026, 0, 3, 15, 30);
  assert.deepEqual(startOf("today", now), new Date(2026, 0, 3));
  assert.deepEqual(startOf("7d", now), new Date(2025, 11, 28));
  assert.deepEqual(startOf("30d", now), new Date(2025, 11, 5));
});

test("the choices survive a refresh, and a broken address counts as no choice", () => {
  const view = { period: "30d", homeId: "flat-london", memberId: "13fbfd47-bbee-494d-be88-deea41caeae9" } as const;
  assert.deepEqual(readView(new URLSearchParams(addressOf(view))), view);
  const none = { period: "7d", homeId: "", memberId: "" } as const;
  assert.equal(addressOf(none), "");
  assert.deepEqual(readView(new URLSearchParams("period=toString&home=<b>&person=1")), none);
});
