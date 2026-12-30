// The picture of a home for the preview of a link, for example in WhatsApp. The server draws it, and a
// server has no 3D view, so these are flat shapes that look like a small model of the home.
import { footprint, solids, type Item, type ItemType } from "../F4-F8/fit.ts";
import { wallPieces, type Level, type RoomType } from "../F4-F8/home.ts";

/**
 * A picture file cannot read the tokens of globals.css, so these are the same colours as numbers.
 * preview.test.ts compares each one with its token.
 */
export const PREVIEW = {
  wall: "#e2ded5", warm: "#ba8e68", cool: "#b6bfc4", soft: "#bfa49b", glass: "#a6e3f2", wood: "#988269",
  accent: "#939f6a", canvas: "#000000", panel: "#1d1d1f", chip: "#262628", text: "#e5e5e5", quiet: "#909093", warning: "#edab40",
};

/** A block of the model, in metres. */
export type Box = { x1: number; y1: number; x2: number; y2: number; bottom: number; top: number; colour: string };

/** The model is cut at this height, so that a person looks into the rooms. */
const CUT = 1.2;
const SILL = 0.8;
const HALF_WALL = 0.06;
/** Furniture can stand a little in the line of a wall. */
const TOUCH = 0.13;

const FLOORS: Partial<Record<RoomType, string>> = { kitchen: PREVIEW.cool, toilet: PREVIEW.cool, hall: PREVIEW.soft, stairs: PREVIEW.soft, store: PREVIEW.soft };
const SOFT: ItemType[] = ["sofa", "armchair", "ottoman", "rug"];
const WHITE: ItemType[] = ["doubleBed", "singleBed", "kitchenCounter", "toilet", "basin", "shower"];
const colourOf = ({ type, fabric }: Item) =>
  SOFT.includes(type) ? (fabric ?? PREVIEW.soft) : WHITE.includes(type) ? PREVIEW.wall : PREVIEW.wood;

/** The walls, with a gap for each door and with glass in each window. */
export function wallsOf(level: Level): Box[] {
  return wallPieces(level).flatMap(({ horizontal, at, from, to }) => {
    const part = (start: number, end: number, bottom: number, top: number, colour: string): Box[] =>
      end - start < 0.02 ? [] : [horizontal
        ? { x1: start, x2: end, y1: at - HALF_WALL, y2: at + HALF_WALL, bottom, top, colour }
        : { x1: at - HALF_WALL, x2: at + HALF_WALL, y1: start, y2: end, bottom, top, colour }];
    const openings = level.openings
      .filter((o) => Math.abs((horizontal ? o.y : o.x) - at) < 0.1)
      .map((o) => {
        const middle = horizontal ? o.x : o.y;
        return { kind: o.kind, start: Math.max(from, middle - o.width / 2), end: Math.min(to, middle + o.width / 2) };
      })
      .filter(({ start, end }) => start < end)
      .sort((a, b) => a.start - b.start);

    const boxes: Box[] = [];
    let done = from;
    for (const { kind, start, end } of openings) {
      boxes.push(...part(done, start, 0, CUT, PREVIEW.wall));
      if (kind === "window") boxes.push(...part(start, end, 0, SILL, PREVIEW.wall), ...part(start, end, SILL, CUT, PREVIEW.glass));
      done = Math.max(done, end);
    }
    return [...boxes, ...part(done, to, 0, CUT, PREVIEW.wall)];
  });
}

/** We look from the front, from the right and from above. */
const isBehind = (a: Box, b: Box) => a.x2 <= b.x1 + TOUCH || a.y2 <= b.y1 + TOUCH || a.top <= b.bottom;

/** What is behind comes first, so that the things in front of it cover it. */
export function inOrder(boxes: Box[]): Box[] {
  const done = new Set<Box>();
  const place = (box: Box, path: Set<Box>) => {
    if (done.has(box) || path.has(box)) return;
    path.add(box);
    for (const other of boxes) if (other !== box && isBehind(other, box) && !isBehind(box, other)) place(other, path);
    done.add(box);
  };
  for (const box of boxes) place(box, new Set());
  return [...done];
}

const shade = (hex: string, light: number) =>
  `#${[1, 3, 5].map((at) => Math.round(parseInt(hex.slice(at, at + 2), 16) * light).toString(16).padStart(2, "0")).join("")}`;

/** One floor of a home with its furniture, as an SVG of this size. */
export function drawHome(level: Level, items: Item[], width: number, height: number): string {
  const floors = level.rooms.map(({ x, y, w, d, type }): Box =>
    ({ x1: x, y1: y, x2: x + w, y2: y + d, bottom: -0.25, top: 0, colour: FLOORS[type] ?? PREVIEW.warm }));
  // A block does not look like a plant.
  const here = items.filter(({ roomId, type }) => type !== "plant" && level.rooms.some(({ id }) => id === roomId));
  const rugs = here.filter(({ type }) => type === "rug").map((item): Box => ({ ...footprint(item), bottom: 0, top: 0.02, colour: colourOf(item) }));
  const furniture = here.flatMap((item) => solids(item).map((box): Box => ({ ...box, bottom: 0, top: Math.min(item.h, CUT), colour: colourOf(item) })));

  const project = (x: number, y: number, z: number) => [(x - y) * 0.866, (x + y) * 0.5 - z];
  const faces = [...inOrder(floors), ...rugs, ...inOrder([...wallsOf(level), ...furniture])].flatMap(({ x1, y1, x2, y2, bottom, top, colour }) => [
    { colour: shade(colour, 0.8), points: [project(x1, y2, top), project(x2, y2, top), project(x2, y2, bottom), project(x1, y2, bottom)] },
    { colour: shade(colour, 0.62), points: [project(x2, y1, top), project(x2, y2, top), project(x2, y2, bottom), project(x2, y1, bottom)] },
    { colour, points: [project(x1, y1, top), project(x2, y1, top), project(x2, y2, top), project(x1, y2, top)] },
  ]);

  const all = faces.flatMap(({ points }) => points), xs = all.map(([x]) => x), ys = all.map(([, y]) => y);
  const left = Math.min(...xs), up = Math.min(...ys), wide = Math.max(...xs) - left, high = Math.max(...ys) - up;
  const scale = Math.min((width - 4) / wide, (height - 4) / high);
  const dx = (width - wide * scale) / 2, dy = (height - high * scale) / 2;
  const shapes = faces.map(({ colour, points }) => {
    const text = points.map(([x, y]) => `${(dx + (x - left) * scale).toFixed(1)},${(dy + (y - up) * scale).toFixed(1)}`).join(" ");
    // The thin line closes the gap between two shapes.
    return `<polygon points="${text}" fill="${colour}" stroke="${colour}" stroke-width="0.6"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${shapes.join("")}</svg>`;
}
