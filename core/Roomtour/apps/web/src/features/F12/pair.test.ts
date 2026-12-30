import assert from "node:assert/strict";
import { test } from "node:test";
import type { BuildingToCompare, PlanHome, SharedPlan, UnitToCompare } from "../../api.ts";
import { compareUnits, type Building } from "./facts.ts";
import { homeOf, keyOfLink, mirrored, pairOf } from "./pair.ts";

const PUNE = { name: "Wakad, Pune", lat: 18.6, lon: 73.76, timezone: "Asia/Kolkata" };
const LONDON = { name: "London", lat: 51.5, lon: -0.07, timezone: "Europe/London" };
const home = (changes: Partial<PlanHome> = {}): PlanHome => ({
  unit: "m", sizesKnown: true, wallHeight: 3, northDeg: 0, address: PUNE, floors: 8, unitFloor: 3,
  rooms: [
    { id: "a", name: "Bedroom", type: "bedroom", corners: [[1, 1], [5, 1], [5, 4], [1, 4]], printedSize: null, note: null },
    { id: "b", name: "Living", type: "living", corners: [[5, 1], [11, 1], [11, 4], [5, 4]], printedSize: null, note: null },
  ],
  openings: [
    { id: "m", kind: "door", x: 11, y: 2, width: 1, main: true, note: null },
    { id: "w", kind: "window", x: 1, y: 2, width: 1.2, main: false, note: null },
  ],
  wallBlocks: [{ x1: 0.9, y1: 1, x2: 1.1, y2: 4 }],
  furniture: [{ id: "bed", kind: "doubleBed", x: 2, y: 2, width: 1.6, depth: 2, turn: 270 }],
  ...changes,
});
const plan = (id: string, changes: Partial<PlanHome> = {}): SharedPlan => ({ id, name: id, home: home(changes), design: null, price: null, currency: null });
const unit = (name: string, changes: Partial<UnitToCompare> = {}): UnitToCompare =>
  ({ id: name, name, floor: 1, mirrored: false, plan_id: "p", price: null, currency: null, ...changes });
const building = (name: string, changes: Partial<BuildingToCompare> = {}): BuildingToCompare =>
  ({ id: name, link: "KEY", name, address: `${name} road`, is_sample: false, floors: 12, units: [], ...changes });
const factsOf = (made: Building, names: [string, string]) =>
  Object.fromEntries(compareUnits(made, names)!.flatMap((group) => group.facts).map((fact) => [fact.name, fact.values]));

test("two units of one building keep their numbers, floors and prices", () => {
  const oak = building("Oak");
  const { building: made, names } = pairOf(
    { building: oak, unit: unit("101", { price: 100, currency: "GBP" }), plan: plan("p") },
    { building: oak, unit: unit("901", { floor: 9, price: 120, currency: "GBP" }), plan: plan("p") },
  );
  assert.deepEqual(names, ["101", "901"]);
  const facts = factsOf(made, names);
  assert.deepEqual(facts.Price, [{ kind: "price", amount: 100 }, { kind: "price", amount: 120 }]);
  assert.deepEqual(facts.Floor, [{ kind: "floor", floor: 1 }, { kind: "floor", floor: 9 }]);
  assert.equal(made.floors, 12);
  // Both have the same building, so no row says so.
  assert.equal(facts.Building, undefined);
});

test("two buildings: each unit has the sun, the floors and the address of its own building", () => {
  const { building: made, names } = pairOf(
    { building: building("Oak"), unit: unit("101"), plan: plan("p") },
    { building: building("Elm", { floors: null }), unit: unit("101"), plan: plan("q", { address: LONDON, floors: 5 }) },
  );
  assert.deepEqual(names, ["101, Oak", "101, Elm"]);
  const facts = factsOf(made, names);
  assert.deepEqual(facts.Building, [{ kind: "text", text: "Oak" }, { kind: "text", text: "Elm" }]);
  assert.deepEqual(facts.Floor, [{ kind: "floor", floor: 1, floors: 12 }, { kind: "floor", floor: 1, floors: 5 }]);
  const [pune, london] = facts["Bedroom, 21 December"] as { sun: { minutes: number } }[];
  assert.notEqual(pune.sun.minutes, london.sun.minutes);
  assert.equal(homeOf(made.units[1], made)!.place.name, "London");
});

test("two buildings with one name, and a price in a second currency", () => {
  const { building: made, names } = pairOf(
    { building: building("Oak", { id: "1" }), unit: unit("101", { price: 100, currency: "INR" }), plan: plan("p") },
    { building: building("Oak", { id: "2" }), unit: unit("101", { price: 5, currency: "GBP" }), plan: plan("p") },
  );
  assert.deepEqual(names, ["101, Oak", "101, Oak (2)"]);
  assert.deepEqual(made.units.map(({ price }) => price), [100, null]);
});

test("a mirrored unit has its doors, sun and furniture on the other side", () => {
  const oak = building("Oak");
  const { building: made, names } = pairOf(
    { building: oak, unit: unit("101"), plan: plan("p") },
    { building: oak, unit: unit("102", { mirrored: true }), plan: plan("p") },
  );
  const facts = factsOf(made, names);
  assert.deepEqual(facts["Main door faces"], [{ kind: "direction", direction: "E" }, { kind: "direction", direction: "W" }]);
  // The size stays, and the bedroom gets the sun of the east in place of the west.
  assert.deepEqual(facts.Bedroom[0], facts.Bedroom[1]);
  assert.notDeepEqual(facts["Bedroom, 21 June"][0], facts["Bedroom, 21 June"][1]);
  const [level] = made.units[1].levels;
  assert.deepEqual(level.rooms.map(({ id, x, w }) => [id, x, w]), [["a", 6, 4], ["b", 0, 6]]);
  assert.deepEqual(level.blocks!.map(({ x1, x2 }) => [x1, x2]), [[9.9, 10.1]]);
  assert.deepEqual(level.furniture!.map(({ x, rot }) => [x, rot]), [[9, 90]]);
});

test("the mirror of a mirror is the plan, with its saved design", () => {
  const design = {
    wallColours: { "0-a:left": "#fff" }, finishes: { "0-a": "oak" }, walls: { "0-a:top": { art: "one" } }, closed: ["0-w"],
    rooms: { "0-a": { look: "warm", feature: "right" } },
    items: [{ id: "i", type: "sofa", name: "Sofa", roomId: "0-a", x: 1, y: 1, w: 2, d: 1, h: 1, rot: 90, added: true }],
  } as unknown as SharedPlan["design"];
  const start = { ...plan("p"), design };
  const once = mirrored(start).design!;
  assert.deepEqual([once.items[0].x, once.items[0].rot], [9, 270]);
  assert.deepEqual(once.wallColours, { "0-a:right": "#fff" });
  assert.deepEqual(once.walls, design!.walls);
  assert.equal(once.rooms["0-a"].feature, "left");
  assert.deepEqual(mirrored(mirrored(start)).design, design);
  const back = mirrored(mirrored(start)).home;
  assert.deepEqual(back.rooms, start.home.rooms);
  assert.deepEqual(back.openings, start.home.openings);
});

test("a unit with no plan has no 3D view", () => {
  const { building: made } = pairOf(
    { building: building("Oak"), unit: unit("1"), plan: plan("p") }, { building: building("Oak"), unit: unit("2"), plan: plan("p") });
  assert.equal(homeOf(made.units[0], made)!.ceiling, 3);
  assert.equal(homeOf({ ...made.units[0], levels: [] }, made), null);
});

test("the key of a pasted link", () => {
  assert.equal(keyOfLink("https://twinnest.homes/s/KIM-4F7Q.abc?plan=1#x"), "KIM-4F7Q.abc");
  assert.equal(keyOfLink("Look at this home: https://twinnest.homes/s/KIM-4F7Q.abc thanks"), "KIM-4F7Q.abc");
  assert.equal(keyOfLink("KIM-4F7Q"), null);
  assert.equal(keyOfLink("https://twinnest.homes/s/%E0%A4%A"), null);
});
