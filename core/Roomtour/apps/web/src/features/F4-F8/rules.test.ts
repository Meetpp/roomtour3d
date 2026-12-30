import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { airflow, windEnters } from "./airflow.ts";
import { basicFurniture, checkItem, doorZones, findPlace, footprint, landed, placeAt, SIZES, solids, styleOf, STYLES, styleSize, type Item } from "./fit.ts";
import { buildLevels, findHome, HOMES, openingsOf, sideOf, wallPieces, type Level, type Place, type Room } from "./home.ts";
import { applyLook, LOOK_IDS, WALL_ART, WALL_DESIGNS } from "./looks.ts";
import { FINISHES } from "./materials.ts";
import { ART_MODELS, isModel, MODELS } from "./models.ts";
import { freeHeights } from "./room-design.ts";
import { giveWay, spreadLabels } from "./labels.ts";
import { dayAndNight, localTime, roomSun, sunAt, sunDay } from "./sun.ts";
import { mergeDesign } from "./plan-design.ts";
import { temperature } from "./temperature.ts";
import { checkVastu, DIRECTIONS, toDirection, VASTU_RULES } from "./vastu.ts";

const london: Place = { name: "", lat: 51.5074, lon: -0.1278, timezone: "Europe/London" };
const sydney: Place = { name: "", lat: -33.8688, lon: 151.2093, timezone: "Australia/Sydney" };
const flat = findHome("flat-london")!;
const [flatLevel] = buildLevels(flat, 1);
const roomOf = (level: Level, id: string) => level.rooms.find((r) => r.id === id)!;

test("saved design: parts of a room that is gone go away, and a new room keeps its furniture", () => {
  const [kept, fresh] = flatLevel.rooms, door = flatLevel.openings[0].id;
  const item = (id: string, roomId: string): Item =>
    ({ id, type: "sofa", name: "Sofa", roomId, x: 1, y: 1, w: 1, d: 1, h: 1, rot: 0, added: true });
  const look = (id: "warm") => ({ look: id, feature: "top" as const });
  const first = {
    wallColours: {}, finishes: {}, walls: {}, closed: [],
    items: [item("first-kept", kept.id), item("first-fresh", fresh.id)],
    rooms: { [kept.id]: look("warm"), [fresh.id]: look("warm") },
  };
  const design = {
    wallColours: { [`${kept.id}:top`]: "a", "0-gone:top": "b" }, finishes: {},
    walls: { [`${kept.id}:left`]: {}, "0-gone:left": {} }, closed: [door, "0-no-door"],
    items: [item("mine", kept.id), item("lost", "0-gone")],
    rooms: { [kept.id]: { ...look("warm"), feature: "left" as const, fan: null as unknown as undefined }, "0-gone": look("warm") },
  };
  assert.deepEqual(mergeDesign([flatLevel], first, design), {
    wallColours: { [`${kept.id}:top`]: "a" }, finishes: {}, walls: { [`${kept.id}:left`]: {} }, closed: [door],
    items: [item("mine", kept.id), item("first-fresh", fresh.id)],
    rooms: { [kept.id]: { look: "warm", feature: "left" }, [fresh.id]: look("warm") },
  });
  // A room that the user made empty stays empty.
  const empty = { ...design, items: [], rooms: first.rooms };
  assert.deepEqual(mergeDesign([flatLevel], first, empty).items, []);
});

test("temperature: follows the units of the sizes, with whole degrees", () => {
  assert.equal(temperature(21.4, "metric"), "21 °C");
  assert.equal(temperature(0, "imperial"), "32 °F");
  assert.equal(temperature(-40, "imperial"), "-40 °F");
  assert.equal(temperature(36.6, "imperial"), "98 °F");
});

test("sample homes: rooms fill the plan, and each opening is on one straight wall", () => {
  for (const home of HOMES) for (const floors of [1, 2, 3, 5]) for (const level of buildLevels(home, floors)) {
    const x = Math.max(...level.rooms.map((r) => r.x + r.w)), y = Math.max(...level.rooms.map((r) => r.y + r.d));
    const area = level.rooms.reduce((sum, r) => sum + r.w * r.d, 0);
    assert.ok(Math.abs(area - x * y) < 0.01, `${home.id} ${level.name}: ${area} of ${x * y}`);
    const pieces = wallPieces(level);
    for (const o of level.openings) {
      const holds = pieces.filter((p) => {
        const [across, along] = p.horizontal ? [o.y, o.x] : [o.x, o.y];
        return Math.abs(p.at - across) < 0.01 && along - o.width / 2 >= p.from + 0.05 && along + o.width / 2 <= p.to - 0.05;
      });
      assert.equal(holds.length, 1, `${home.id} ${o.id}`);
      const rooms = level.rooms.filter((r) => sideOf(r, o)).length;
      assert.equal(rooms, o.kind === "window" || o.main ? 1 : 2, `${home.id} ${o.id} rooms`);
    }
  }
});

test("bungalow floors", () => {
  const home = findHome("bungalow-ahmedabad")!;
  assert.equal(buildLevels(home, 5).length, 5);
  assert.ok(buildLevels(home, 1)[0].rooms.some((r) => r.type === "mainBedroom"));
  const ids = buildLevels(home, 5).flatMap((l) => l.rooms.map((r) => r.id));
  assert.equal(new Set(ids).size, ids.length);
});

test("F5: local time follows daylight saving", () => {
  assert.equal(localTime("2026-06-21", 540, "Europe/London").toISOString(), "2026-06-21T08:00:00.000Z");
  assert.equal(localTime("2026-12-21", 540, "Europe/London").toISOString(), "2026-12-21T09:00:00.000Z");
  assert.equal(localTime("2026-06-21", 540, "Asia/Kolkata").toISOString(), "2026-06-21T03:30:00.000Z");
});

test("F5: London sun goes from east to west, and differs between June and December", () => {
  const morning = sunAt(london, "2026-06-21", 9 * 60), evening = sunAt(london, "2026-06-21", 17 * 60);
  assert.ok(morning.azimuth > 45 && morning.azimuth < 135, `${morning.azimuth}`);
  assert.ok(evening.azimuth > 225 && evening.azimuth < 315, `${evening.azimuth}`);
  assert.ok(sunAt(london, "2026-06-21", 720).altitude - sunAt(london, "2026-12-21", 720).altitude > 40);
});

test("F5: noon sun on 21 June is north in Sydney and south in London", () => {
  assert.equal(toDirection(sunAt(sydney, "2026-06-21", 720).azimuth), "N");
  assert.equal(toDirection(sunAt(london, "2026-06-21", 13 * 60).azimuth), "S");
});

test("F5: turning north by 180 degrees moves the sun to the other side of the home", () => {
  const day = sunDay(london, "2026-03-20");
  const kitchen = roomOf(flatLevel, "0-kitchen"); // one window, on the left
  const west = roomSun(flatLevel, kitchen, flat.sharedSides, 0, day);
  const east = roomSun(flatLevel, kitchen, flat.sharedSides, 180, day);
  assert.ok(west.spans[0].from > 11 * 60 && west.parts.includes("afternoon") && !west.parts.includes("morning"));
  assert.ok(east.spans[0].to < 13 * 60 && east.parts.includes("morning") && !east.parts.includes("afternoon"));
  assert.equal(roomSun(flatLevel, roomOf(flatLevel, "0-bath"), flat.sharedSides, 0, day).minutes, 0);
});

test("day and night: a low sun in front of a window, and a dark sky", () => {
  const day = sunDay(london, "2026-12-25"), living = roomOf(flatLevel, "0-living");
  const at = (minutes: number) => sunAt(london, "2026-12-25", minutes).altitude;
  const times = dayAndNight(flatLevel, living, flat.sharedSides, 0, day);
  assert.ok(at(times.day) >= 6 && at(times.day) < 16 && at(times.night) < -50);
  assert.ok(roomSun(flatLevel, living, flat.sharedSides, 0, day).spans.some((s) => s.from <= times.day && times.day < s.to));
  assert.ok(at(dayAndNight(flatLevel, roomOf(flatLevel, "0-bath"), flat.sharedSides, 0, day).day) > 14); // no window: noon
});

test("F8: airflow scores", () => {
  const score = (id: string, closed: string[] = []) => airflow(flatLevel, roomOf(flatLevel, id), flat.sharedSides, new Set(closed));
  assert.equal(score("0-living"), "good");
  assert.equal(score("0-living", ["0-living-w1"]), "medium");
  assert.equal(score("0-bed2"), "medium");
  assert.equal(score("0-bed2", ["0-bed2-w"]), "low");
  assert.equal(score("0-bed2", ["0-bed2-door"]), "low");
  assert.equal(score("0-hall"), "low"); // the main door of a flat opens to a corridor, not to the outside
});

test("F6: directions follow north", () => {
  assert.deepEqual([0, 22, 23, 180, 338, 337].map(toDirection), ["N", "N", "NE", "S", "N", "NW"]);
  const row = (north: number, item: string) => checkVastu([flatLevel], north).find((r) => r.item === item)!;
  assert.deepEqual([row(0, "mainDoor").direction, row(0, "mainDoor").result], ["N", "match"]);
  assert.deepEqual([row(180, "mainDoor").direction, row(180, "mainDoor").result], ["S", "noMatch"]);
  assert.equal(row(0, "kitchen").result, "match"); // north-west
  assert.equal(row(90, "kitchen").result, "noMatch"); // north-east
  assert.equal(row(0, "prayer").result, "notFound");
});

const level: Level = {
  index: 0, name: "", rooms: [{ id: "r", name: "", type: "living", x: 0, y: 0, w: 4, d: 3 }],
  openings: [{ id: "d", kind: "door", x: 2, y: 3, width: 0.9 }],
};
const r: Room = level.rooms[0];
const place = (w: number, d: number, h = 0.8, items: Item[] = []) => findPlace({ w, d, h }, level, r, items, 2.7).result;

test("F4: size results with a reason", () => {
  assert.equal(place(2, 0.9).fit, "fits");
  const long = place(4.4, 0.9);
  assert.ok(long.fit === "no" && long.reason === "tooLong" && Math.abs(long.by - 0.4) < 1e-9);
  assert.deepEqual(place(3.5, 3.5), { fit: "no", reason: "tooBig" });
  const high = place(1, 0.6, 3);
  assert.ok(high.fit === "no" && high.reason === "tooHigh");
  assert.deepEqual(place(3.9, 2.95), { fit: "no", reason: "door" });
});

test("F4: less than 60 cm free is tight", () => {
  const open: Level = { ...level, openings: [] };
  const free = (d: number) => findPlace({ w: 3.9, d, h: 1 }, open, r, [], 2.7).result.fit;
  assert.equal(free(2.4), "fits");
  assert.equal(free(2.45), "tight");
});

test("F4: a moved item", () => {
  const sofa: Item = { id: "s", type: "sofa", name: "", roomId: "r", x: 1.1, y: 0.45, w: 2, d: 0.9, h: 0.8, rot: 0, added: true };
  const table: Item = { ...sofa, id: "t", x: 3, y: 0.5, w: 1, d: 1 };
  const reason = (item: Item, items: Item[] = []) => { const f = checkItem(item, level, items, 2.7); return f.fit === "no" ? f.reason : f.fit; };
  assert.equal(reason(sofa, [sofa, table]), "fits");
  assert.equal(reason({ ...sofa, x: 0.9 }), "wall");
  assert.equal(reason({ ...sofa, x: 2 }, [table]), "items");
  assert.equal(reason({ ...sofa, x: 2, y: 2.55 }), "door");
  assert.equal(reason({ ...sofa, w: 4, x: 2, y: 1.2 }), "tight"); // it cuts the room into two parts
});

test("F7: basic furniture never blocks a door or another item", () => {
  for (const home of HOMES) {
    const levels = buildLevels(home, 3);
    const items = basicFurniture(levels, home.ceiling, (t) => t);
    for (const l of levels) for (const item of items.filter((i) => l.rooms.some((x) => x.id === i.roomId))) {
      assert.notEqual(checkItem(item, l, items, home.ceiling).fit, "no", `${home.id} ${item.id}`);
    }
    for (const type of ["sofa", "tvUnit", "coffeeTable", "wardrobe", "kitchenCounter", "toilet", "basin", "shower"] as const) {
      assert.ok(items.some((i) => i.type === type), `${home.id} has no ${type}`);
      assert.ok(SIZES[type]);
    }
    assert.ok(doorZones(levels[0], levels[0].rooms[0]).length);
    assert.ok(openingsOf(levels[0], levels[0].rooms[0], []).length);
  }
});

test("F5: a place with no sunrise has no sun hours, and it does not break", () => {
  const tromso: Place = { name: "", lat: 69.65, lon: 18.96, timezone: "Europe/Oslo" };
  const living = roomOf(flatLevel, "0-living");
  assert.deepEqual(roomSun(flatLevel, living, [], 0, sunDay(tromso, "2026-12-21")), { spans: [], minutes: 0, parts: [] });
  assert.ok(sunDay(tromso, "2026-06-21").every((s) => s.altitude > 0)); // the sun does not set
});

test("F6: the approved table, for each direction", () => {
  const table = Object.fromEntries(Object.entries(VASTU_RULES).map(([item, r]) => [item, [r.good.join(), r.bad.join()]]));
  assert.deepEqual(table, {
    mainDoor: ["N,E,NE", "S,SW,SE"], kitchen: ["SE,NW", "NE,SW,N"], mainBedroom: ["SW", "NE,SE"],
    living: ["N,E,NE", ""], prayer: ["NE,N,E", "S,SW"], toilet: ["NW,N,SE", "NE,SW"],
  });
  const seen = DIRECTIONS.map((_, i) => checkVastu([flatLevel], i * 45).find((r) => r.item === "mainDoor")!.result);
  assert.deepEqual(seen, ["match", "match", "match", "noMatch", "noMatch", "noMatch", "noRule", "noRule"]);
});

test("F6: each direction that does not match has a reason and three remedies", () => {
  const text = JSON.parse(readFileSync(new URL("../../messages/en.json", import.meta.url), "utf8"));
  for (const [item, { good, bad }] of Object.entries(VASTU_RULES)) for (const direction of bad) {
    assert.ok(!good.includes(direction), `${item} ${direction} is good and bad`);
    assert.ok(text[`vastu.why.${item}.${direction}`], `vastu.why.${item}.${direction}`);
    for (const n of [1, 2, 3]) assert.ok(text[`vastu.fix.${item}.${n}`], `vastu.fix.${item}.${n}`);
  }
});

test("F8: wind enters only on the side that it blows on", () => {
  const sides = (north: number, wind: number) => (["top", "right", "bottom", "left"] as const).filter((s) => windEnters(s, north, wind));
  assert.deepEqual(sides(0, 0), ["top"]);
  assert.deepEqual(sides(0, 45), ["top", "right"]);
  assert.deepEqual(sides(90, 90), ["top"]); // the top of the plan faces east
});

test("looks: each look gives every sample room furniture that fits", () => {
  for (const home of HOMES) for (const id of LOOK_IDS) for (const level of buildLevels(home, 3)) {
    let here = basicFurniture([level], home.ceiling, (type) => type);
    for (const r of level.rooms) here = applyLook(level, r, here, home.ceiling, id, (type) => type).items;
    for (const item of here) assert.notEqual(checkItem(item, level, here, home.ceiling).fit, "no", `${home.id} ${level.name} ${id} ${item.id}`);
    const living = level.rooms.find((r) => r.type === "living");
    if (living) for (const type of ["sofa", "tvUnit", "coffeeTable", "rug"]) assert.ok(here.some((i) => i.roomId === living.id && i.type === type), `${home.id} ${id} ${type}`);
  }
});

test("looks: furniture that the user added stays where it is", () => {
  const living = flatLevel.rooms.find((r) => r.type === "living")!;
  const mine: Item = { id: "own", type: "desk", name: "", roomId: living.id, ...SIZES.desk, x: living.x + 1, y: living.y + 0.5, rot: 0, added: true };
  const { items } = applyLook(flatLevel, living, [mine], flat.ceiling, "dark", (type) => type);
  const after = items.find((i) => i.id === "own")!;
  assert.deepEqual([after.x, after.y, after.rot], [mine.x, mine.y, mine.rot]);
});

test("F4: a corner sofa leaves its inner corner free", () => {
  const sofa = { type: "sofa" as const, style: "corner" as const, w: 2.6, d: 1.8, x: 5, y: 5 };
  for (const rot of [0, 90, 180, 270] as const) {
    const parts = solids({ ...sofa, rot });
    assert.equal(parts.length, 2);
    const a = (rot * Math.PI) / 180, px = 0.8, py = 0.6;
    const x = 5 + px * Math.cos(a) - py * Math.sin(a), y = 5 + px * Math.sin(a) + py * Math.cos(a);
    assert.ok(!parts.some((p) => x > p.x1 && x < p.x2 && y > p.y1 && y < p.y2), `free corner at ${rot}`);
  }
});

test("wall designs stay clear of doors and windows", () => {
  const window = { from: 1, to: 2, bottom: 0.9, top: 2.1 };
  assert.deepEqual(freeHeights(1.4, 1.5, 2.7, [window]), [[0, 0.9], [2.1, 2.7]]);
  assert.deepEqual(freeHeights(0.4, 0.5, 2.7, [window]), [[0, 2.7]]);
});

test("room labels never cover each other", () => {
  const free = [{ x: 0, y: 0, w: 50, h: 20 }, { x: 100, y: 5, w: 50, h: 20 }];
  const seen = { x: 0, y: 0, w: 50, h: 20, partly: false }, behind = { ...seen, y: 10, partly: true }, far = { ...behind, y: 60 };
  assert.deepEqual(giveWay([behind, seen, far]), [seen, far]); // a hidden room gives its place to a room that shows
  assert.deepEqual(spreadLabels(free), [0, 5]); // a label with enough space does not move
  let seed = 7;
  const random = (max: number) => ((seed = (seed * 16807) % 2147483647) / 2147483647) * max;
  for (let round = 0; round < 200; round++) {
    const boxes = Array.from({ length: 10 }, () => ({ x: random(300), y: random(200), w: 40 + random(80), h: 20 + random(30) }));
    const ys = spreadLabels(boxes);
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b, k) => {
      const covers = Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(ys[i] - ys[i + 1 + k]) < (a.h + b.h) / 2;
      assert.ok(!covers, `round ${round}`);
    }));
  }
});

test("team rules: no fetch and no plain colour in a component", () => {
  for (const file of readdirSync(import.meta.dirname).filter((f) => f.endsWith(".tsx"))) {
    const code = readFileSync(`${import.meta.dirname}/${file}`, "utf8");
    assert.doesNotMatch(code, /\bfetch\(/, `${file}: call the API in src/api.ts`);
    assert.doesNotMatch(code, /["' ](bg|text|border)-(red|green|blue|gray|slate|zinc|amber)-\d/, `${file}: use the colours of DESIGN.md`);
  }
});

test("an item that the user drops stays inside the room, at any point of any room", () => {
  for (const home of HOMES) for (const l of buildLevels(home, 2)) for (const r of l.rooms) for (const type of Object.keys(SIZES) as (keyof typeof SIZES)[]) {
    const size = SIZES[type];
    for (const fx of [0, 0.03, 0.4, 0.5, 0.97, 1]) for (const fy of [0, 0.3, 0.5, 1]) {
      const pose = placeAt({ type, ...size }, r, r.x + fx * r.w, r.y + fy * r.d), f = footprint(pose);
      const over = [[f.x2 - f.x1, r.w, r.x - f.x1, f.x2 - r.x - r.w], [f.y2 - f.y1, r.d, r.y - f.y1, f.y2 - r.y - r.d]];
      for (const [long, room, low, high] of over) assert.ok(long > room || Math.max(low, high) < 0.002, `${home.id} ${r.id} ${type}`);
    }
  }
});

test("a sofa that the user drops near a wall stands with its back to that wall", () => {
  const big = { id: "r", x: 1, y: 2, w: 6, d: 6 } as Room, sofa = { type: "sofa", ...SIZES.sofa } as const;
  const at = (x: number, y: number) => { const p = placeAt(sofa, big, x, y); return [p.x, p.y, p.rot]; };
  assert.deepEqual(at(4, 2.3), [4, 2.45, 0]);
  assert.deepEqual(at(6.8, 5), [6.55, 5, 90]);
  assert.deepEqual(at(4, 7.8), [4, 7.55, 180]);
  assert.deepEqual(at(1.2, 5), [1.45, 5, 270]);
});

test("the API accepts each design that a buyer can select", () => {
  const api = readFileSync(`${import.meta.dirname}/../../../../api/app/routers/homes.py`, "utf8");
  const known = (name: string) => [...(api.split(name)[1].split("]")[0].matchAll(/"(\w+)"/g))].map((m) => m[1]).sort();
  assert.deepEqual(known("WallDesign = Literal["), [...WALL_DESIGNS].sort());
  assert.deepEqual(known("WallArt = Literal["), [...WALL_ART].sort());
  assert.deepEqual(known("Finish = Literal["), [...FINISHES].sort());
  assert.deepEqual(known("look: Literal["), [...LOOK_IDS].sort());
  assert.deepEqual(known("Style = Literal["), [...new Set(Object.values(STYLES).flat())].sort());
});

test("each real product has its 3D file, and an old item without a model keeps its look", () => {
  const files = readdirSync(`${import.meta.dirname}/../../../public/3d/models`);
  for (const name of [...Object.keys(MODELS), ...Object.keys(ART_MODELS), "vase", "tableLamp", "plant"]) assert.ok(files.includes(`${name}.glb`), name);
  assert.equal(styleOf({ type: "sofa" }), "straight");
  assert.equal(styleOf({ type: "floorLamp" }), undefined);
  // Two types can use the same word, such as a wood bed and a wood armchair.
  assert.ok(isModel("armchair", "wood") && !isModel("doubleBed", "wood"));
  assert.deepEqual(styleSize("doubleBed", "wood"), SIZES.doubleBed);
  // Each model fits the size limits of the form.
  for (const { w, d, h } of Object.values(MODELS)) assert.ok(Math.min(w, d) >= 0.1 && Math.max(w, d, h) <= 10);
});

test("an item that does not fit after a drag goes back, and a new one goes away", () => {
  const items = basicFurniture([flatLevel], flat.ceiling, (type) => type);
  const from = items[0];
  // Its middle is outside the home.
  const bad = { ...from, x: -5 };
  assert.equal(landed(bad, from, flatLevel, items, flat.ceiling), from);
  assert.equal(landed(bad, null, flatLevel, items, flat.ceiling), null);
  assert.equal(landed(from, bad, flatLevel, items, flat.ceiling), from);
});
