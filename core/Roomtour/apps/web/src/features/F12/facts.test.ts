import assert from "node:assert/strict";
import { test } from "node:test";
import { en } from "../../i18n/en.ts";
import { wallPieces, sideOf, type Level, type Room, type RoomType } from "../F4-F8/home.ts";
import { canCompare, compareUnits, isHidden, markOf, type Building, type Mark, type Unit, type Value } from "./facts.ts";
import { ONE_HOME, SAMPLE_BUILDING } from "./sample-units.ts";

const unit = (no: string) => SAMPLE_BUILDING.units.find((one) => one.no === no)!;
const factsOf = (building: Building, a: string, b: string) =>
  compareUnits(building, [a, b])!.flatMap((group) => group.facts);
const fact = (building: Building, a: string, b: string, name: string) => {
  const found = factsOf(building, a, b).find((one) => one.name === name);
  assert.ok(found, `no fact "${name}"`);
  return found.values;
};
const having = (...units: Unit[]): Building => ({ ...SAMPLE_BUILDING, units });

const room = (name: string, type: RoomType, x = 0): Room => ({ id: name, name, type, x, y: 0, w: 3, d: 4 });
const plan = (...rooms: Room[]): Level[] => [{ index: 0, name: "Flat", rooms, openings: [] }];

test("two units show the same facts, in the order of the requirement", () => {
  const names = (a: string, b: string) =>
    compareUnits(SAMPLE_BUILDING, [a, b])!.map((group) => [group.id, group.facts.map((one) => one.name)]);
  assert.deepEqual(names("A-501", "A-502"), [
    ["sizes", ["Gross internal area", "Living room", "Kitchen", "Main bedroom", "Bathroom", "Hall"]],
    ["cost", ["Price"]],
    ["sun", ["Main bedroom, 21 June", "Main bedroom, 21 December"]],
    ["airflow", ["Living room", "Kitchen", "Main bedroom"]],
    ["position", ["Main door faces", "Floor"]],
  ]);
  // The other way round, and with a bigger unit, the order stays.
  assert.deepEqual(names("A-503", "A-501"), names("A-501", "A-503"));
});

test("sizes, sun and airflow are estimates. Price and position are not", () => {
  const groups = compareUnits(SAMPLE_BUILDING, ["A-501", "A-502"])!;
  assert.deepEqual(groups.filter((group) => group.estimate).map((group) => group.id), ["sizes", "sun", "airflow"]);
});

test("the gross internal area is the floor inside the outer walls", () => {
  const [small, big] = fact(SAMPLE_BUILDING, "A-501", "A-503", "Gross internal area") as { squareMetres: number }[];
  assert.equal(small.squareMetres.toFixed(1), "61.6");
  assert.equal(big.squareMetres.toFixed(1), "80.6");
});

test("a room that only one unit has says so", () => {
  const [small, big] = fact(SAMPLE_BUILDING, "A-501", "A-503", "Bedroom 2");
  assert.deepEqual(small, { kind: "noRoom" });
  assert.deepEqual(big, { kind: "size", width: 4.3, depth: 2.6 });
  assert.deepEqual(fact(SAMPLE_BUILDING, "A-501", "A-503", "Bedroom 2, 21 June")[0], { kind: "noRoom" });
});

test("rooms with the same name go together, and the others in the order of the plan", () => {
  const a = { ...unit("A-501"), no: "1", levels: plan(room("Bedroom 2", "bedroom"), room("Bedroom 3", "bedroom", 3), room("Lounge", "living", 6)) };
  const b = { ...unit("A-501"), no: "2", levels: plan(room("bedroom 3", "bedroom"), room("Guest room", "bedroom", 3), room("Living room", "living", 6), room("Family room", "living", 9)) };
  assert.deepEqual(
    compareUnits(having(a, b), ["1", "2"])![0].facts.map((one) => one.name),
    ["Gross internal area", "Lounge / Living room", "Family room", "Bedroom 2 / Guest room", "Bedroom 3"],
  );
});

test("two rooms with one name stay two rooms", () => {
  const a = { ...unit("A-501"), no: "1", levels: plan(room("Bathroom", "toilet"), room("Bathroom", "toilet", 3)) };
  const b = { ...unit("A-501"), no: "2", levels: plan(room("Bathroom", "toilet")) };
  assert.deepEqual(
    compareUnits(having(a, b), ["1", "2"])![0].facts.slice(1).map((one) => [one.name, one.values[1]?.kind]),
    [["Bathroom", "size"], ["Bathroom", "noRoom"]],
  );
});

test("sun: each bedroom has the start and the end, on the longest and on the shortest day", () => {
  // The bedroom of A-501 looks south, and the one of A-502 looks north.
  const sun = (day: string) => fact(SAMPLE_BUILDING, "A-501", "A-502", `Main bedroom, ${day}`) as { sun: { spans: { from: number; to: number }[] } }[];
  const [south, north] = sun("21 December");
  assert.equal(south.sun.spans.length, 1);
  assert.ok(south.sun.spans[0].from > 8 * 60 && south.sun.spans[0].to < 16 * 60);
  assert.deepEqual(north.sun.spans, []);
  // In June the sun rises and sets north of east and west: early and late sun.
  const [, early] = sun("21 June");
  assert.equal(early.sun.spans.length, 2);
  assert.ok(early.sun.spans[0].to < 9 * 60 && early.sun.spans[1].from > 17 * 60);
});

test("airflow, direction and floor of each unit", () => {
  assert.deepEqual(fact(SAMPLE_BUILDING, "A-501", "A-503", "Floor"), [{ kind: "floor", floor: 5 }, { kind: "floor", floor: 5 }]);
  assert.deepEqual(fact(SAMPLE_BUILDING, "A-501", "A-503", "Main door faces"), [
    { kind: "direction", direction: "N" }, { kind: "direction", direction: "E" },
  ]);
  const airflow = compareUnits(SAMPLE_BUILDING, ["A-501", "A-503"])![3].facts;
  assert.deepEqual(airflow.find((one) => one.name === "Main bedroom")!.values, [
    { kind: "airflow", score: "medium" }, { kind: "airflow", score: "good" },
  ]);
});

test("a fact that nobody gave is null, and only that fact", () => {
  assert.deepEqual(fact(SAMPLE_BUILDING, "A-501", "A-1102", "Price"), [{ kind: "price", amount: 465_000 }, null]);

  const noNorth = having(unit("A-501"), { ...unit("A-502"), northDeg: null, floor: null });
  for (const name of ["Main bedroom, 21 June", "Main bedroom, 21 December", "Main door faces", "Floor"]) {
    const [known, missing] = fact(noNorth, "A-501", "A-502", name);
    assert.ok(known, name);
    assert.equal(missing, null, name);
  }
  assert.ok(fact(noNorth, "A-501", "A-502", "Living room").every(Boolean));

  const noAddress = { ...SAMPLE_BUILDING, place: null };
  assert.deepEqual(fact(noAddress, "A-501", "A-502", "Main bedroom, 21 June"), [null, null]);
});

test("a unit with no plan yet has no sizes. It does not say that the rooms are not there", () => {
  const noPlan = having(unit("A-501"), { ...unit("A-502"), levels: [] });
  for (const name of ["Gross internal area", "Living room", "Main bedroom, 21 June"]) {
    assert.equal(fact(noPlan, "A-501", "A-502", name)[1], null, name);
  }
});

test("the ground floor is a floor, and a price of 0 is a price", () => {
  const ground = having(unit("A-501"), { ...unit("A-502"), floor: 0, price: 0 });
  assert.deepEqual(fact(ground, "A-501", "A-502", "Floor")[1], { kind: "floor", floor: 0 });
  assert.deepEqual(fact(ground, "A-501", "A-502", "Price")[1], { kind: "price", amount: 0 });
});

test("both units come from one building, so two builders are never on one screen", () => {
  const other = having({ ...unit("A-502"), no: "B-101" });
  assert.equal(compareUnits(SAMPLE_BUILDING, ["A-501", "B-101"]), null);
  assert.equal(compareUnits(other, ["A-501", "B-101"]), null);
});

test("there is nothing to compare before the buyer selects two different units", () => {
  for (const chosen of [["", ""], ["A-501", ""], ["", "A-501"], ["A-501", "A-501"]] as [string, string][]) {
    assert.equal(compareUnits(SAMPLE_BUILDING, chosen), null, chosen.join());
  }
});

test("a link for one unit shows no comparison", () => {
  assert.equal(canCompare(SAMPLE_BUILDING), true);
  assert.equal(canCompare(having(unit("A-501"))), false);
  assert.equal(canCompare(having()), false);
  assert.equal(canCompare(ONE_HOME), false);
});

test("the mark follows the text that the buyer sees", () => {
  assert.equal(markOf("5.20 × 4.40 m", "5.20 × 4.40 m"), "same");
  assert.equal(markOf("£465,000", "£460,000"), "different");
  // Nobody can say if a missing fact is different.
  assert.equal(markOf("£465,000", null), "unknown");
  assert.equal(markOf(null, null), "unknown");
});

test("only the differences: a fact that is the same goes away, and a missing fact stays", () => {
  // Without the missing fact, the buyer would think that it is the same.
  const marks: Mark[] = ["same", "different", "unknown"];
  assert.deepEqual(marks.filter((mark) => !isHidden(mark, true)), ["different", "unknown"]);
  assert.deepEqual(marks.filter((mark) => !isHidden(mark, false)), marks);
});

test("the switch says how many facts it hides, also when that is none", () => {
  assert.equal(en.compare.hidden(4), "4 facts are the same, so they are hidden.");
  assert.equal(en.compare.hidden(1), "1 fact is the same, so it is hidden.");
  assert.equal(en.compare.hidden(0), "No fact is the same, so nothing is hidden.");
});

test("sample units: rooms fill the plan, and each opening is on one straight wall", () => {
  for (const { no, levels: [level] } of SAMPLE_BUILDING.units) {
    const width = Math.max(...level.rooms.map((r) => r.x + r.w)), depth = Math.max(...level.rooms.map((r) => r.y + r.d));
    const area = level.rooms.reduce((sum, r) => sum + r.w * r.d, 0);
    assert.ok(Math.abs(area - width * depth) < 0.01, `${no}: ${area} of ${width * depth}`);
    const pieces = wallPieces(level);
    for (const o of level.openings) {
      const holds = pieces.filter((p) => {
        const [across, along] = p.horizontal ? [o.y, o.x] : [o.x, o.y];
        return Math.abs(p.at - across) < 0.01 && along - o.width / 2 >= p.from + 0.05 && along + o.width / 2 <= p.to - 0.05;
      });
      assert.equal(holds.length, 1, `${no} ${o.id}`);
      assert.equal(level.rooms.filter((r) => sideOf(r, o)).length, o.kind === "window" || o.main ? 1 : 2, `${no} ${o.id} rooms`);
    }
  }
});

test("each value has a kind that the table can write", () => {
  const kinds = new Set(factsOf(SAMPLE_BUILDING, "A-501", "A-503").flatMap((one) => one.values).map((value: Value | null) => value?.kind));
  assert.deepEqual([...kinds].sort(), ["airflow", "area", "direction", "floor", "noRoom", "price", "size", "sun"]);
});
