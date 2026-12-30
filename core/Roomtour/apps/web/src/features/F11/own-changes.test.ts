import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { HOMES } from "../F4-F8/home.ts";
import type { HomeState } from "../F4-F8/state";
import { addressOf, keepChanges, otherCopy, ownCopy, putOwnCopy, readChanges, sameHome, withDesign } from "./own-changes.ts";

const home = HOMES[1];
const [living, bedroom] = home.layouts[0].rooms.map(({ id }) => `0-${id}`);
const sofa = { id: "s", type: "sofa", name: "Sofa", roomId: living, x: 1, y: 1, w: 2, d: 0.9, h: 0.8, rot: 0, added: false } as const;
const bed = { ...sofa, id: "b", type: "doubleBed", name: "Bed", roomId: bedroom } as const;
const start: HomeState = {
  floors: home.floors, unitFloor: 0, northDeg: 0, place: home.place, wallColours: {}, finishes: {}, items: [sofa, bed],
  rooms: { [living]: { look: "warm", feature: "top" }, [bedroom]: { look: "warm", feature: "top" } }, closed: [], walls: {},
};
const dark: HomeState = { ...start, rooms: { ...start.rooms, [living]: { look: "dark", feature: "left" } }, finishes: { [living]: "darkWood" } };

beforeEach(() => {
  const all = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => all.get(key) ?? null,
      setItem: (key: string, value: string) => void all.set(key, value),
      removeItem: (key: string) => void all.delete(key),
    },
  });
});

test("the device keeps the changes of each home apart", () => {
  assert.equal(readChanges(home, null, start), null);
  keepChanges(home.id, null, dark);
  assert.deepEqual(readChanges(home, null, start), dark);
  assert.equal(readChanges({ ...home, id: "a-different-home" }, null, start), null);
  keepChanges(home.id, null, null);
  assert.equal(readChanges(home, null, start), null);
});

test("changes in the copy of a different person do not replace the own changes", () => {
  keepChanges(home.id, null, dark);
  keepChanges(home.id, "copy-of-ben", { ...start, northDeg: 90 });
  assert.deepEqual(readChanges(home, null, start), dark);
  assert.equal(readChanges(home, "copy-of-ben", start)?.northDeg, 90);
});

test("changes stay when the business corrects the plan later, and a room that is gone goes away", () => {
  keepChanges(home.id, null, { ...dark, finishes: { [living]: "darkWood", "0-gone": "wood" }, items: [{ ...sofa, roomId: "0-gone" }, bed] });
  const kept = readChanges(home, null, start)!;
  assert.deepEqual(kept.finishes, { [living]: "darkWood" });
  assert.deepEqual(kept.items, [bed]);
});

test("a wrong value on the device never stops the page", () => {
  for (const value of ["{", "null", "5", '"text"', "{}"]) {
    localStorage.setItem(`home-changes-${home.id}`, value);
    assert.equal(readChanges(home, null, start), null, value);
  }
});

test("a browser that refuses storage never stops the page", () => {
  const refuse = () => { throw new Error("refused"); };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: refuse, setItem: refuse, removeItem: refuse } });
  keepChanges(home.id, null, dark);
  putOwnCopy(home.id, { id: "1", editKey: "k", consent: false });
  assert.equal(readChanges(home, null, start), null);
  assert.equal(ownCopy(home.id), null);
});

test("the time zone of the weather service and the order of the fields are not a change", () => {
  assert.ok(sameHome(start, { ...start, place: { ...start.place, timezone: "Europe/Paris" } }));
  const { closed, ...others } = start;
  assert.ok(sameHome(start, { closed, ...others }));
  assert.ok(!sameHome(start, dark));
  assert.ok(!sameHome(start, { ...start, items: [{ ...sofa, x: 1.1 }, bed] }));
  assert.ok(!sameHome(start, { ...start, place: { ...start.place, lat: 10 } }));
});

test("the home starts with the design of the business", () => {
  assert.equal(withDesign(home, start, null), start);
  const { wallColours, finishes, items, rooms, closed, walls } = { ...dark, items: [sofa] };
  const seen = withDesign(home, start, { wallColours, finishes, items, rooms, closed, walls });
  assert.deepEqual(seen, { ...dark, items: [sofa] });
});

test("the own copy has the same place on the device as in the 3D view", () => {
  const copy = { id: "1", editKey: "k", consent: true };
  putOwnCopy(home.id, copy);
  assert.deepEqual(ownCopy(home.id), copy);
  assert.deepEqual(JSON.parse(localStorage.getItem(`home-copy-${home.id}`)!), copy);
  const view = readFileSync(new URL("../F4-F8/explorer.tsx", import.meta.url), "utf8");
  assert.ok(view.includes("const storeKey = (homeId: string) => `home-copy-${homeId}`;"), "The 3D view has a new key. Change copyKey too.");
});

test("the copy in the address is of a different person, or the own one", () => {
  putOwnCopy(home.id, { id: "mine", editKey: "k", consent: false });
  assert.equal(otherCopy(home.id, ""), null);
  assert.equal(otherCopy(home.id, "?plan=a&copy=mine"), null);
  assert.equal(otherCopy(home.id, "?plan=a&copy=of-ben"), "of-ben");
});

test("the link opens what the person sees: the plan, and the copy if one is open", () => {
  assert.equal(addressOf("/s/KEY", null, null), "/s/KEY");
  assert.equal(addressOf("/s/KEY", "a", null), "/s/KEY?plan=a");
  assert.equal(addressOf("/s/KEY", "a", "c"), "/s/KEY?plan=a&copy=c");
  assert.equal(addressOf("/s/KEY", null, "c"), "/s/KEY?copy=c");
});

test("the code of the business stays in the address, but only if it looks like a code", () => {
  assert.equal(addressOf("/s/KEY", null, null, "NOR-7K2M"), "/s/KEY?org=NOR-7K2M");
  assert.equal(addressOf("/s/KEY", "a", "c", "NOR-7K2M"), "/s/KEY?org=NOR-7K2M&plan=a&copy=c");
  for (const wrong of ["", null, undefined, "a&copy=x", "<b>", "https://example.com", "A".repeat(40)]) {
    assert.equal(addressOf("/s/KEY", "a", null, wrong), "/s/KEY?plan=a");
  }
});
