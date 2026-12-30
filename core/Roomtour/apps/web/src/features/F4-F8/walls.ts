// The walls of an uploaded plan: what the plan draws, with its real place and thickness.
// The sample homes have no drawn walls. For them scene.ts uses the sides of the rooms.

import { boundary, SIDES, wallPieces, type Face, type Level, type Opening, type Room, type Side, type WallBlock } from "./home.ts";

/** A drawn wall belongs to the side of a room when it is this near. */
const NEAR = 0.35;
const OUTER = 0.18;
const INNER = 0.1;
export const DOOR_TOP = 2.1;
const RAILING = 1.05;

export const sillOf = (o: Opening) => (o.kind !== "window" ? 0 : o.width < 0.7 ? 1.4 : o.width < 1.5 ? 0.9 : 0.06);
export const topOf = (o: Opening) => (o.open ? Infinity : o.kind === "passage" ? 2.3 : DOOR_TOP);

/** One straight piece of wall, with the same room on each side. `a` is above or left, `b` is below or right. */
export type DrawnWall = WallBlock & { low: number; high: number; horizontal: boolean; a?: Face; b?: Face; outer: boolean; railing: boolean };
/** Where the wall of an opening is: its middle across the wall, and its thickness. */
export type Frame = { at: number; thick: number };

type Span = [number, number];
const isLevel = (b: WallBlock) => b.x2 - b.x1 >= b.y2 - b.y1;
const across = (b: WallBlock, horizontal: boolean): Span => (horizontal ? [b.y1, b.y2] : [b.x1, b.x2]);
const along = (b: WallBlock, horizontal: boolean): Span => (horizontal ? [b.x1, b.x2] : [b.y1, b.y2]);
const block = (horizontal: boolean, [p, q]: Span, [s, t]: Span): WallBlock =>
  horizontal ? { x1: p, y1: s, x2: q, y2: t } : { x1: s, y1: p, x2: t, y2: q };
const middle = ([p, q]: Span) => (p + q) / 2;

/** The parts of a span that no cut covers. */
function without([from, to]: Span, cuts: Span[]): Span[] {
  const free: Span[] = [];
  let at = from;
  for (const [p, q] of [...cuts].sort((a, b) => a[0] - b[0])) {
    if (q <= at) continue;
    if (p >= to) break;
    if (p > at) free.push([at, p]);
    at = q;
  }
  if (at < to) free.push([at, to]);
  return free;
}

/** The parts of the room sides where the plan draws no wall, no door and no window. */
export function bareSides(level: Level) {
  const blocks = level.blocks ?? [];
  return wallPieces(level).flatMap((piece) => {
    const { horizontal, at, from, to } = piece;
    const cuts = level.openings
      .filter((o) => Math.abs((horizontal ? o.y : o.x) - at) < 0.01)
      .map((o): Span => { const m = horizontal ? o.x : o.y; return [m - o.width / 2, m + o.width / 2]; });
    for (const b of blocks) {
      const [p, q] = across(b, horizontal);
      if (Math.abs(middle([p, q]) - at) <= NEAR || (p <= at && q >= at)) cuts.push(along(b, horizontal));
    }
    return without([from, to], cuts).filter(([p, q]) => q - p > 0.02).map((span) => ({ ...piece, span }));
  });
}

/** The wall beside this part of a line: its place and thickness. */
function frameAt(blocks: WallBlock[], horizontal: boolean, at: number, [from, to]: Span, plain: number): Frame {
  let best: Frame | null = null, least = 0.5;
  for (const b of blocks) {
    const [s, t] = across(b, horizontal), [p, q] = along(b, horizontal);
    if (t - s > 0.5 || Math.abs(middle([s, t]) - at) > NEAR) continue;
    // A wall in the same direction tells the thickness better than a crossing one.
    const away = Math.max(p - to, from - q, 0) + (isLevel(b) === horizontal ? 0 : 0.25);
    if (away < least) [best, least] = [{ at: middle([s, t]), thick: t - s }, away];
  }
  return best ?? { at, thick: plain };
}

/** The part of a wall outside this rectangle. */
function cutOut(b: WallBlock, hole: WallBlock): WallBlock[] {
  if (b.x1 >= hole.x2 || b.x2 <= hole.x1 || b.y1 >= hole.y2 || b.y2 <= hole.y1) return [b];
  const y1 = Math.max(b.y1, hole.y1), y2 = Math.min(b.y2, hole.y2);
  return [
    { ...b, y2: y1 }, { ...b, y1: y2 }, { x1: b.x1, x2: hole.x1, y1, y2 }, { x1: hole.x2, x2: b.x2, y1, y2 },
  ].filter((p) => p.x2 - p.x1 > 0.01 && p.y2 - p.y1 > 0.01);
}

/** The rooms on both sides of a wall, cut where a room ends. */
function faces(level: Level, b: WallBlock): { span: Span; a?: Face; b?: Face }[] {
  const horizontal = isLevel(b), at = middle(across(b, horizontal)), [from, to] = along(b, horizontal);
  const nearest = (spot: number, side: Side): Face | undefined => {
    let best: Face | undefined, least = NEAR;
    for (const room of level.rooms) {
      const line = boundary(room, side), away = Math.abs(line.at - at);
      if (spot > line.from && spot < line.to && away < least) [best, least] = [{ room, side }, away];
    }
    return best;
  };
  const ends = level.rooms.flatMap((r) => (horizontal ? [r.x, r.x + r.w] : [r.y, r.y + r.d])).filter((v) => v > from && v < to);
  const cuts = [from, ...[...new Set(ends)].sort((p, q) => p - q), to];
  const parts: { span: Span; a?: Face; b?: Face }[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const spot = (cuts[i] + cuts[i + 1]) / 2, a = nearest(spot, horizontal ? "bottom" : "right"), c = nearest(spot, horizontal ? "top" : "left");
    const last = parts.at(-1), short = cuts[i + 1] - cuts[i] < 0.25;
    // The end of a wall at a corner is too short to have its own rooms.
    if (last && (short || (last.a?.room === a?.room && last.b?.room === c?.room))) last.span[1] = cuts[i + 1];
    else if (last && last.span[1] - last.span[0] < 0.25) Object.assign(last, { span: [last.span[0], cuts[i + 1]], a, b: c });
    else parts.push({ span: [cuts[i], cuts[i + 1]], a, b: c });
  }
  return parts;
}

/** All walls of a level with drawn walls, and the frame of each opening. */
export function drawnWalls(level: Level, ceiling: number): { walls: DrawnWall[]; frames: Map<string, Frame> } {
  const blocks = level.blocks ?? [], pieces = wallPieces(level);
  const frames = new Map<string, Frame>(), walls: DrawnWall[] = [];
  const holes: WallBlock[] = [], parts: { part: WallBlock; low: number; high: number }[] = [];
  for (const o of level.openings) {
    const piece = pieces.find(({ horizontal, at, from, to }) => {
      const [spot, line] = horizontal ? [o.x, o.y] : [o.y, o.x];
      return Math.abs(line - at) < 0.01 && spot >= from && spot <= to;
    });
    // Where two rooms are one open space, a wall that the plan draws stays.
    if (!piece || o.open || (piece.a ?? piece.b)?.room.balcony && !(piece.a && piece.b)) continue;
    const { horizontal, at } = piece, m = horizontal ? o.x : o.y, span: Span = [m - o.width / 2, m + o.width / 2];
    const frame = frameAt(blocks, horizontal, at, span, piece.a && piece.b ? INNER : OUTER);
    const wall: Span = [frame.at - frame.thick / 2, frame.at + frame.thick / 2];
    frames.set(o.id, frame);
    holes.push(block(horizontal, span, [wall[0] - 0.08, wall[1] + 0.08]));
    for (const [low, high] of [[0, sillOf(o)], [topOf(o), ceiling]]) if (high - low > 0.001) parts.push({ part: block(horizontal, span, wall), low, high });
  }
  for (const b of blocks) {
    for (const part of holes.reduce((all, hole) => all.flatMap((p) => cutOut(p, hole)), [b])) parts.push({ part, low: 0, high: ceiling });
  }
  // The plan draws nothing here, but the reader sees no opening. A closed wall is the safe answer.
  for (const { horizontal, at, span, a, b } of bareSides(level)) {
    const frame = frameAt(blocks, horizontal, at, span, a && b ? INNER : OUTER);
    parts.push({ part: block(horizontal, span, [frame.at - frame.thick / 2, frame.at + frame.thick / 2]), low: 0, high: ceiling });
  }
  for (const { part, low, high } of parts) {
    const horizontal = isLevel(part);
    for (const { span, a, b } of faces(level, part)) {
      const outer = !a !== !b, railing = outer && low === 0 && !!(a ?? b)?.room.balcony;
      walls.push({ ...block(horizontal, span, across(part, horizontal)), low, high: railing ? Math.min(high, RAILING) : high, horizontal, a, b, outer, railing });
    }
  }
  return { walls, frames };
}

/** How far the wall goes into the room on each side: from the line of the room to the face of the wall. */
export function insets(walls: DrawnWall[], r: Room): Record<Side, number> {
  const deepest = (side: Side) => {
    const line = boundary(r, side).at;
    return Math.max(0, ...walls.flatMap((w) => {
      if ((side === "bottom" || side === "right" ? w.a : w.b)?.room.id !== r.id || w.horizontal !== (side === "top" || side === "bottom")) return [];
      const [p, q] = along(w, w.horizontal), [s, t] = across(w, w.horizontal);
      return q - p < 0.5 ? [] : [side === "top" || side === "left" ? t - line : line - s];
    }));
  };
  return Object.fromEntries(SIDES.map((side) => [side, deepest(side)])) as Record<Side, number>;
}
