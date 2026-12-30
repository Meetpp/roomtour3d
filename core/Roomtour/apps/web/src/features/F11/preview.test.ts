import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Item } from "../F4-F8/fit.ts";
import { buildLevels, HOMES } from "../F4-F8/home.ts";
import { drawHome, inOrder, PREVIEW, wallsOf, type Box } from "./preview.ts";

const flat = HOMES.find(({ kind }) => kind === "flat")!;
const [level] = buildLevels(flat, flat.floors);
const sofa = { id: "s", type: "sofa", name: "Sofa", roomId: level.rooms[0].id, x: 2, y: 1, w: 2, d: 0.9, h: 0.8, rot: 0, added: false } as Item;
const box = (x1: number, y1: number, x2: number, y2: number, top = 1): Box => ({ x1, y1, x2, y2, bottom: 0, top, colour: "#ffffff" });

test("the picture of each home fits in its frame", () => {
  for (const home of HOMES) {
    const [first] = buildLevels(home, home.floors);
    const svg = drawHome(first, [{ ...sofa, roomId: first.rooms[0].id }], 760, 560);
    const points = [...svg.matchAll(/points="([^"]+)"/g)].flatMap(([, all]) => all.split(" ").map((point) => point.split(",").map(Number)));
    assert.ok(points.length > first.rooms.length * 4, home.id);
    for (const [x, y] of points) assert.ok(x >= 0 && x <= 760 && y >= 0 && y <= 560, `${home.id}: ${x},${y}`);
  }
});

test("a door leaves a gap in the wall, and a window has a low wall with glass on it", () => {
  const walls = wallsOf(level);
  const at = (x: number, y: number) => walls.filter((w) => x > w.x1 - 0.01 && x < w.x2 + 0.01 && y > w.y1 - 0.01 && y < w.y2 + 0.01);
  for (const { id, kind, x, y } of level.openings) {
    if (kind === "window") assert.deepEqual(at(x, y).map(({ colour }) => colour).sort(), [PREVIEW.glass, PREVIEW.wall].sort(), id);
    else assert.deepEqual(at(x, y), [], id);
  }
});

test("a thing in front is drawn after the thing behind it", () => {
  const back = box(0, 0, 4, 0.1), chair = box(1, 0.2, 2, 1), front = box(0, 3, 4, 3.1), right = box(4, 0, 4.1, 3);
  for (const boxes of [[front, right, chair, back], [chair, back, right, front], [right, front, back, chair]]) {
    const order = inOrder(boxes);
    assert.equal(order.length, 4);
    assert.ok(order.indexOf(back) < order.indexOf(chair));
    assert.ok(order.indexOf(chair) < order.indexOf(front));
    assert.ok(order.indexOf(chair) < order.indexOf(right));
  }
});

test("the colours are the tokens of globals.css", () => {
  const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
  const TOKENS: Record<keyof typeof PREVIEW, string> = {
    wall: "mat-wall", warm: "mat-floor-warm", cool: "mat-floor-cool", soft: "mat-floor-soft", glass: "mat-glass", wood: "mat-bounce",
    accent: "accent", canvas: "background", panel: "surface-1", chip: "surface-2", text: "foreground", quiet: "muted-foreground", warning: "warning",
  };
  for (const [name, token] of Object.entries(TOKENS)) {
    // The second value is the dark one. The materials have only one.
    const values = [...css.matchAll(new RegExp(`--${token}: oklch\\(([^)]+)\\)`, "g"))].map(([, value]) => value.split(" ").map(Number));
    assert.equal(PREVIEW[name as keyof typeof PREVIEW], hexOf(values[1] ?? values[0]), `${name} is --${token}`);
  }
});

function hexOf([l, c, h]: number[]): string {
  const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180);
  const [x, y, z] = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3);
  const rgb = [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
  return `#${rgb.map((v) => {
    const light = Math.min(1, Math.max(0, v));
    return Math.round(255 * (light <= 0.0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0");
  }).join("")}`;
}
