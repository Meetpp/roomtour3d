import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "../F4-F8/fit.ts";
import { HOMES } from "../F4-F8/home.ts";
import { corners, placeToStand, positionsIn, type Point } from "./positions.ts";

const ROOMS = [
  ...HOMES.flatMap((home) => home.layouts.flatMap((layout) => layout.rooms)),
  { x: 3, y: -2, w: 0.8, d: 6 },
  { x: 0, y: 0, w: 1, d: 1 },
];

test("each room gives 4 different positions, inside the room and away from its walls", () => {
  for (const room of ROOMS) {
    const spots = corners(room);
    assert.equal(spots.length, 4);
    assert.equal(new Set(spots.map(({ from }) => from.join())).size, 4);
    for (const { from: [x, y] } of spots) {
      const toWalls = [x - room.x, room.x + room.w - x, y - room.y, room.y + room.d - y];
      // An outer wall is 18 cm thick, and half of it is inside the room.
      assert.ok(Math.min(...toWalls) > 0.1, `${JSON.stringify(room)}: ${toWalls}`);
    }
  }
});

test("from a corner, the camera looks through the middle of the room to the other corner", () => {
  for (const room of ROOMS) {
    for (const { from, to } of corners(room)) {
      assert.ok(Math.abs((from[0] + to[0]) / 2 - (room.x + room.w / 2)) < 1e-9);
      assert.ok(Math.abs((from[1] + to[1]) / 2 - (room.y + room.d / 2)) < 1e-9);
    }
  }
});

/** A room of 4 x 4 m with this furniture: left, right, top and bottom in metres. The camera stands at the top left. */
const placeIn = (...furniture: { x1: number; x2: number; y1: number; y2: number; tall: boolean }[]) =>
  placeToStand(corners({ x: 0, y: 0, w: 4, d: 4 })[0], (x, y, tall) =>
    furniture.some((f) => (f.tall || !tall) && x > f.x1 && x < f.x2 && y > f.y1 && y < f.y2),
  ).map((metres) => Number(metres.toFixed(6)));

test("in a room without furniture, the camera stands in the corner", () => {
  assert.deepEqual(placeIn(), [0.45, 0.45]);
});

test("the camera never stands in a cupboard, and it stays near its corner", () => {
  const [x, y] = placeIn({ x1: 0, x2: 0.7, y1: 0, y2: 2, tall: true });
  assert.ok(x > 0.7 && x < 1.5, `${x}`);
  assert.ok(y < 1.5, `${y}`);
});

test("a cupboard next to the corner does not fill the picture, but a low bed can be there", () => {
  const cupboard = { x1: 0.7, x2: 2.5, y1: 0, y2: 0.6 };
  assert.deepEqual(placeIn({ ...cupboard, tall: false }), [0.45, 0.45]);
  const [x, y] = placeIn({ ...cupboard, tall: true });
  // In front of the cupboard, so the camera looks along its doors.
  assert.ok(y > 0.6 && y < 1.2, `${y}`);
  assert.equal(x, 0.45);
});

test("a room that is full of furniture still gives a picture", () => {
  assert.deepEqual(placeIn({ x1: 0, x2: 4, y1: 0, y2: 4, tall: true }), [0.45, 0.45]);
});

const room = (w: number, d: number) => ({ id: "0-room", name: "Room", type: "kitchen" as const, x: 10, y: 20, w, d });
/** Furniture with its middle at x, y from the corner of the room. */
const item = (type: Item["type"], x: number, y: number, w: number, d: number, h: number, more: Partial<Item> = {}) =>
  ({ id: `${type}-${x}-${y}`, type, roomId: "0-room", name: type, x: 10 + x, y: 20 + y, w, d, h, rot: 0, added: false, ...more }) as Item;
/** A picture of a room is about 80 degrees wide. */
const HALF = (40 * Math.PI) / 180;
/** True when the middle of this furniture is in the picture, and not just in front of the camera. */
const shows = ({ from, to }: { from: Point; to: Point }, { x, y }: Item) => {
  const turn = Math.atan2(y - from[1], x - from[0]) - Math.atan2(to[1] - from[1], to[0] - from[0]);
  return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < HALF && Math.hypot(x - from[0], y - from[1]) > 0.8;
};

test("each of the 4 positions of a kitchen shows its counter, also when all furniture is at one wall", () => {
  const counter = item("kitchenCounter", 1.5, 0.3, 2.6, 0.6, 0.9);
  const spots = positionsIn(room(3, 3.3), [counter]);
  assert.equal(new Set(spots.map((spot) => JSON.stringify(spot))).size, 4);
  spots.forEach((spot, index) => assert.ok(shows(spot, counter), `position ${index + 1}: ${JSON.stringify(spot)}`));
});

test("each position of a small bathroom shows something", () => {
  const furniture = [item("toilet", 0.4, 0.4, 0.4, 0.7, 0.8), item("basin", 1.5, 0.3, 0.6, 0.45, 0.85)];
  const spots = positionsIn(room(1.8, 2.2), furniture);
  assert.equal(spots.length, 4);
  spots.forEach((spot, index) => assert.ok(furniture.some((one) => shows(spot, one)), `position ${index + 1}: ${JSON.stringify(spot)}`));
});

test("a shower is glass, so a picture of only a shower counts as empty", () => {
  const basin = item("basin", 0.3, 1.8, 0.45, 0.6, 0.85), shower = item("shower", 1.6, 0.5, 0.9, 0.9, 2);
  const spots = positionsIn(room(2.1, 2.4), [basin, shower]);
  spots.forEach((spot, index) => assert.ok(shows(spot, basin), `position ${index + 1}: ${JSON.stringify(spot)}`));
});

test("a corner that already shows the furniture stays", () => {
  const bed = item("doubleBed", 2, 1.1, 1.6, 2, 1);
  const cupboard = item("wardrobe", 3.6, 3, 0.6, 1.8, 2.1);
  const sofa = item("sofa", 0.6, 3.4, 0.9, 2, 0.8);
  const spots = positionsIn(room(4, 4), [bed, cupboard, sofa]);
  corners(room(4, 4)).forEach(({ to }, index) => assert.deepEqual(spots[index].to, to));
});

test("the camera never stands in furniture, and furniture of a different room changes nothing", () => {
  const cupboard = item("wardrobe", 0.5, 0.3, 1, 0.6, 2.1);
  for (const { from: [x, y] } of positionsIn(room(4, 4), [cupboard])) assert.ok(x > 11 || y > 20.6, `${x}, ${y}`);
  assert.deepEqual(positionsIn(room(4, 4), [{ ...cupboard, roomId: "0-hall" }]), corners(room(4, 4)));
});

test("a room with no furniture, a rug or a hanging lamp keeps its corners", () => {
  for (const type of ["rug", "hangingLamp"] as const) {
    assert.deepEqual(positionsIn(room(4, 4), [item(type, 1, 1, 2, 2, 2)]), corners(room(4, 4)), type);
  }
});
