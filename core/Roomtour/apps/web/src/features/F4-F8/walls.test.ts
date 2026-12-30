import assert from "node:assert/strict";
import test from "node:test";
import { basicFurniture, checkItem } from "./fit.ts";
import type { Level } from "./home.ts";
import { applyLook } from "./looks.ts";
import { bareSides, drawnWalls, insets } from "./walls.ts";

// Two rooms side by side, with a door between them. The plan draws no wall below the hall.
const level: Level = {
  index: 0, name: "", patches: [],
  rooms: [
    { id: "bed", name: "Bed", type: "bedroom", x: 0, y: 0, w: 4, d: 4 },
    { id: "hall", name: "Hall", type: "hall", x: 4, y: 0, w: 2, d: 4 },
  ],
  openings: [{ id: "door", kind: "door", x: 4, y: 3, width: 1 }],
  blocks: [
    { x1: -0.2, y1: -0.2, x2: 6.2, y2: 0 },
    { x1: -0.2, y1: 0, x2: 0, y2: 4 },
    { x1: 6, y1: 0, x2: 6.2, y2: 4 },
    { x1: 3.95, y1: 0, x2: 4.1, y2: 2.6 },
    { x1: 3.95, y1: 3.5, x2: 4.1, y2: 4 },
    { x1: -0.2, y1: 4, x2: 4.1, y2: 4.2 },
  ],
  furniture: [{ id: "bed-plan-1", roomId: "bed", type: "doubleBed", x: 1, y: 2, w: 1.8, d: 2, rot: 270 }],
};

test("the walls keep the place and the thickness of the plan", () => {
  const { walls, frames } = drawnWalls(level, 2.7);
  const between = walls.filter((w) => w.a?.room.id === "bed" && w.b?.room.id === "hall");
  assert.ok(between.length >= 2 && between.every((w) => Math.abs(w.x1 - 3.95) < 1e-9 && Math.abs(w.x2 - 4.1) < 1e-9));
  // The door cuts the wall, and the wall goes on above it.
  assert.ok(walls.every((w) => w.low > 0 || w.y1 >= 3.5 || w.y2 <= 2.5 || w.x1 > 4.1 || w.x2 < 3.95));
  assert.ok(between.some((w) => w.low === 2.1 && w.high === 2.7));
  assert.ok(Math.abs(frames.get("door")!.thick - 0.15) < 1e-9);
  assert.ok(Math.abs(insets(walls, level.rooms[0]).right - 0.05) < 1e-9);
});

test("a side without a drawn wall is known", () => {
  const bare = bareSides(level).filter(({ span: [p, q] }) => q - p > 0.5);
  assert.deepEqual(bare.map((s) => [s.a?.room.id, s.a?.side]), [["hall", "bottom"]]);
});

test("a room shows the furniture of the plan, in its size and at its place", () => {
  const items = basicFurniture([level], 2.7, (type) => type);
  assert.deepEqual(items.map((i) => i.type), ["doubleBed"]);
  const [bed] = applyLook(level, level.rooms[0], items, 2.7, "warm", (type) => type).items;
  assert.deepEqual([bed.x, bed.y, bed.w, bed.d, bed.rot], [1, 2, 1.8, 2, 270]);
  assert.notEqual(checkItem({ ...bed, x: 3.5 }, level, [], 2.7).fit, "fits");
});
