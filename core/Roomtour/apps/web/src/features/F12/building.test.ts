import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlanHome, SharedPlan } from "../../api.ts";
import { buildingOf } from "./building.ts";
import { drawingOf } from "./drawing.ts";
import { canCompare, compareUnits, type Fact } from "./facts.ts";
import { SAMPLE_BUILDING } from "./sample-units.ts";

const ADDRESS = { name: "Wakad, Pune", lat: 18.6, lon: 73.76, timezone: "Asia/Kolkata" };
const home = (changes: Partial<PlanHome> = {}): PlanHome => ({
  unit: "m", sizesKnown: true, wallBlocks: [], furniture: [], wallHeight: 2.7, northDeg: 90, address: ADDRESS, floors: 8, unitFloor: 3,
  rooms: [
    { id: "a", name: "Bedroom", type: "bedroom", corners: [[1, 1], [5, 1], [5, 4], [1, 4]], printedSize: null, note: null },
    { id: "b", name: "Balcony", type: "balcony", corners: [[5, 1], [7, 1], [7, 4], [5, 4]], printedSize: null, note: null },
  ],
  openings: [
    { id: "d", kind: "door", x: 5, y: 2.5, width: 0.9, main: false, note: null },
    { id: "w", kind: "window", x: 3, y: 1, width: 1.2, main: false, note: null },
  ],
  ...changes,
});
const plan = (name: string, changes: Partial<PlanHome> = {}): SharedPlan => ({ id: name, name, home: home(changes), design: null, price: null, currency: null });
const shared = (...plans: SharedPlan[]) => ({ name: "Oak Park", organization_name: "Acme Homes", plans });
const groupsOf = (...plans: SharedPlan[]) => {
  const building = buildingOf(shared(...plans));
  const [a, b] = building.units;
  return compareUnits(building, [a.no, b.no])!;
};
const byName = (facts: Fact[]) => Object.fromEntries(facts.map((fact) => [fact.name, fact.values]));
const factsOf = (...plans: SharedPlan[]) => byName(groupsOf(...plans).flatMap((group) => group.facts));

test("a project with no finished plan keeps the sample units", () => {
  assert.equal(buildingOf(shared()), SAMPLE_BUILDING);
  assert.equal(canCompare(buildingOf({ ...shared(), organization_name: null })), false);
});

test("each finished plan is one unit of the project", () => {
  const building = buildingOf(shared(plan("Type A"), plan("Type B", { unitFloor: 5, northDeg: null })));
  assert.equal(building.name, "Oak Park");
  assert.deepEqual(building.units.map(({ no, floor, northDeg, price }) => [no, floor, northDeg, price]), [
    ["Type A", 3, 90, null],
    ["Type B", 5, null, null],
  ]);
  assert.equal(canCompare(building), true);
});

test("a unit shows the price of its plan, in one currency", () => {
  const priced = (name: string, price: number, currency: string) => ({ ...plan(name), price, currency });
  const building = buildingOf(shared(priced("A", 100, "GBP"), priced("B", 200, "GBP"), priced("C", 300, "INR")));
  assert.equal(building.currency, "GBP");
  assert.deepEqual(building.units.map(({ price }) => price), [100, 200, null]);
});

test("one finished plan has nothing to compare with", () => {
  assert.equal(canCompare(buildingOf(shared(plan("Type A")))), false);
});

test("two plans with one name stay two units", () => {
  const { units } = buildingOf(shared(plan("Type A"), { ...plan("Type A"), id: "2" }, { ...plan("Type A"), id: "3" }));
  assert.deepEqual(units.map(({ no }) => no), ["Type A", "Type A (2)", "Type A (3)"]);
  const named = buildingOf(shared(plan("Type A (2)"), { ...plan("Type A"), id: "2" }, { ...plan("Type A"), id: "3" })).units;
  assert.deepEqual(named.map(({ no }) => no), ["Type A (2)", "Type A", "Type A (3)"]);
});

test("a balcony shows its size, but the area inside the outer walls does not count it", () => {
  const facts = factsOf(plan("Type A"), plan("Type B"));
  assert.deepEqual(facts["Gross internal area"][0], { kind: "area", squareMetres: 12 });
  assert.deepEqual(facts.Balcony[0], { kind: "size", width: 2, depth: 3 });
});

const room = (id: string, name: string, type: PlanHome["rooms"][number]["type"], corners: [number, number][]) =>
  ({ id, name, type, corners, printedSize: null, note: null });

test("an L-shaped room is one room with the sizes of both parts", () => {
  const rooms = [
    room("l", "Living", "living", [[0, 0], [6, 0], [6, 3], [4, 3], [4, 6], [0, 6]]),
    room("b", "Bath", "toilet", [[4, 3], [6, 3], [6, 6], [4, 6]]),
    room("h", "Passage", "hall", [[0, 6], [6, 6], [6, 7], [0, 7]]),
  ];
  const groups = groupsOf(plan("Type A", { rooms, openings: [] }), plan("Type B", { rooms, openings: [] }));
  const facts = byName(groups.find(({ id }) => id === "sizes")!.facts);
  assert.deepEqual(facts.Living[0], { kind: "size", width: 4, depth: 6, parts: [{ width: 2, depth: 3 }] });
  assert.deepEqual(facts.Passage[0], { kind: "size", width: 6, depth: 1 });
  const names = groups.flatMap((group) => group.facts.map(({ name }) => name));
  assert.ok(!names.some((name) => name.includes("part")), names.join());
  assert.deepEqual(facts["Gross internal area"][0], { kind: "area", squareMetres: 42 });
});

test("the area has the walls between the rooms, and not the wall to the balcony", () => {
  // Two rooms with a wall of 20 cm between them, and a balcony behind a different wall.
  const rooms = [
    room("a", "Living", "living", [[0, 0], [4, 0], [4, 3], [0, 3]]),
    room("b", "Bedroom", "bedroom", [[4.2, 0], [8.2, 0], [8.2, 3], [4.2, 3]]),
    room("c", "Balcony", "balcony", [[8.4, 0], [9.4, 0], [9.4, 3], [8.4, 3]]),
  ];
  const area = factsOf(plan("Type A", { rooms, openings: [] }), plan("Type B"))["Gross internal area"][0];
  assert.ok(area?.kind === "area" && Math.abs(area.squareMetres - 24.6) < 1e-6, JSON.stringify(area));
});

test("an L-shaped balcony does not count in the area", () => {
  const rooms = [
    room("a", "Living", "living", [[0, 0], [4, 0], [4, 3], [0, 3]]),
    room("c", "Balcony", "balcony", [[4, 0], [5, 0], [5, 4], [0, 4], [0, 3], [4, 3]]),
  ];
  const facts = factsOf(plan("Type A", { rooms, openings: [] }), plan("Type B"));
  assert.deepEqual(facts["Gross internal area"][0], { kind: "area", squareMetres: 12 });
});

test("a value that nobody gave is not a guess", () => {
  const facts = factsOf(plan("Type A", { northDeg: null, address: null, unitFloor: null }), plan("Type B", { address: null }));
  assert.deepEqual(facts["Bedroom, 21 June"], [null, null]); // The explorer uses Pune until the address is set.
  assert.equal(facts["Main door faces"][0], null);
  assert.equal(facts.Floor[0], null);
  assert.deepEqual(facts.Price, [null, null]);
});

test("a main door between two rooms is a wrong reading, so its direction is not available", () => {
  const door = { id: "d", kind: "door" as const, width: 0.9, main: true, note: null };
  const facts = factsOf(plan("Type A", { openings: [{ ...door, x: 5, y: 2.5 }] }), plan("Type B", { openings: [{ ...door, x: 1, y: 2.5 }] }));
  // The top of the plan is east, so its left side is north.
  assert.deepEqual(facts["Main door faces"], [null, { kind: "direction", direction: "N" }]);
});

test("the sun uses the address of the first plan that has one", () => {
  const building = buildingOf(shared(plan("Type A", { address: { ...ADDRESS, lat: null } }), plan("Type B")));
  assert.deepEqual(building.place, ADDRESS);
});

test("the floors of the building show only when the plans agree", () => {
  assert.equal(buildingOf(shared(plan("A"), plan("B", { floors: null }))).floors, 8);
  assert.equal(buildingOf(shared(plan("A"), plan("B", { floors: 12 }))).floors, null);
});

test("the drawing of a unit has the rooms, sizes and openings of its facts", () => {
  const drawing = drawingOf(buildingOf(shared(plan("Type A"))).units[0])!;
  assert.equal(drawing.name, "Type A");
  assert.deepEqual(drawing.rooms.map(({ name, x, y, width, depth }) => [name, x, y, width, depth]), [
    ["Bedroom", 0, 0, 400, 300],
    ["Balcony", 400, 0, 200, 300],
  ]);
  assert.deepEqual(drawing.rooms[0].openings.map(({ kind, wall }) => [kind, wall]), [["door", "east"], ["window", "north"]]);
  for (const unit of SAMPLE_BUILDING.units) assert.equal(drawingOf(unit)!.rooms.length, unit.levels[0].rooms.length, unit.no);
  assert.equal(drawingOf({ ...SAMPLE_BUILDING.units[0], levels: [] }), null);
});
