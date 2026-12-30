import assert from "node:assert/strict";
import test from "node:test";
import { addressAt, isAt, moveBy } from "./plan-on-map.ts";

const pune = { lat: 18.5, lon: 73.8 };

test("a point moves by metres", () => {
  const { lat, lon } = moveBy(pune, 3, -7);
  assert.ok(Math.abs((lat - pune.lat) * 111_320 + 7) < 1e-6);
  assert.ok(Math.abs((lon - pune.lon) * 111_320 * Math.cos((18.5 * Math.PI) / 180) - 3) < 1e-6);
});

test("the name of the address stays while the building is near it", () => {
  const old = { name: "12 Lake Road", ...pune, timezone: "Asia/Kolkata" };
  assert.equal(addressAt(old, moveBy(pune, 40, 40)).name, "12 Lake Road");
  assert.match(addressAt(old, { lat: 48.85, lon: 2.35 }).name, /48\.85000, 2\.35000/);
  assert.equal(addressAt(old, pune).timezone, null);
});

test("an address that the plan prints keeps its name on the first point", () => {
  assert.equal(addressAt({ name: "Baner, Pune", lat: null, lon: null, timezone: null }, pune).name, "Baner, Pune");
  assert.match(addressAt(null, pune).name, /18\.50000, 73\.80000/);
});

test("a name made from a point follows the point", () => {
  const first = addressAt(null, pune);
  assert.notEqual(addressAt(first, moveBy(pune, 50, 0)).name, first.name);
});

test("the building gets the name of the place that the person searched", () => {
  assert.equal(addressAt({ name: "12 Lake Road", ...pune, timezone: null }, { lat: 25.08, lon: 55.14 }, "Dubai Marina").name, "Dubai Marina");
  const street = { lat: 25.08, lon: 55.14, kind: "street", box: null };
  assert.ok(isAt(street, moveBy(street, 300, 300)));
  assert.ok(!isAt(street, moveBy(street, 5000, 0)));
  const town = { ...street, kind: "place", box: [54.9, 24.9, 55.6, 25.4] as [number, number, number, number] };
  assert.ok(isAt(town, moveBy(town, 9000, 0)));
  assert.ok(!isAt({ ...town, kind: "country" }, town));
});
