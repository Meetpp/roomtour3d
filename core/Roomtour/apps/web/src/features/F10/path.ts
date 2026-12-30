import { BODY, type Rect, type Spot } from "../plan-to-home/parts/three/walk.ts";

/** The way of a person through the home, for a walkthrough clip. No Three.js here, so a test can run it. Metres. */

/** The size of a square of the grid. */
const CELL = 0.1;
/** Nearer than this to a wall or to furniture, a step costs more. So the way goes through the middle of a door. */
const ROOMY = 0.45;
/** A start or an end that is not free moves to a free place at most this far away. */
const NEAR = 1.2;
const SMOOTH_TIMES = 20;

const STEPS = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => [dx, dz])).filter(([dx, dz]) => dx || dz);

const gap = ({ x1, x2, z1, z2 }: Rect, x: number, z: number) =>
  Math.hypot(Math.max(x1 - x, 0, x - x2), Math.max(z1 - z, 0, z - z2));

export function findWays(solids: Rect[], floors: Rect[]) {
  const left = Math.min(...floors.map((f) => f.x1)), top = Math.min(...floors.map((f) => f.z1));
  const wide = Math.ceil((Math.max(...floors.map((f) => f.x2)) - left) / CELL) + 1;
  const deep = Math.ceil((Math.max(...floors.map((f) => f.z2)) - top) / CELL) + 1;
  const spot = (i: number): Spot => ({ x: left + (i % wide) * CELL, z: top + Math.floor(i / wide) * CELL });
  /** What a step to this square costs. 0: a person cannot stand here. */
  const cost = Float32Array.from({ length: wide * deep }, (_, i) => {
    const { x, z } = spot(i);
    if (!floors.some((f) => gap(f, x, z) < 0.02)) return 0;
    let free = ROOMY;
    for (const s of solids) free = Math.min(free, gap(s, x, z));
    return free < BODY ? 0 : 1 + 6 * (1 - free / ROOMY);
  });

  function nearest(to: Spot): number | null {
    let best = -1, away = NEAR;
    for (let i = 0; i < cost.length; i++) {
      if (!cost[i]) continue;
      const { x, z } = spot(i), far = Math.hypot(x - to.x, z - to.z);
      if (far < away) [best, away] = [i, far];
    }
    return best < 0 ? null : best;
  }

  /** The best way from one place to another, or null when a wall or a closed room is between them. */
  return function way(from: Spot, to: Spot): Spot[] | null {
    const start = nearest(from), end = nearest(to);
    if (start === null || end === null) return null;
    const sum = new Float32Array(cost.length).fill(Infinity), before = new Int32Array(cost.length).fill(-1);
    // Squares with almost the same sum wait in the same list, so nothing needs to be sorted.
    const waiting: number[][] = [[start]];
    sum[start] = 0;
    for (let at = 0; at < waiting.length && before[end] < 0 && start !== end; at++) {
      for (const i of waiting[at] ?? []) {
        if (Math.floor(sum[i]) !== at) continue;
        const x = i % wide, z = Math.floor(i / wide);
        for (const [dx, dz] of STEPS) {
          if (x + dx < 0 || x + dx >= wide || z + dz < 0 || z + dz >= deep) continue;
          const next = i + dx + dz * wide;
          // Never across the corner of a wall.
          if (!cost[next] || !cost[i + dx] || !cost[i + dz * wide]) continue;
          const total = sum[i] + cost[next] * Math.hypot(dx, dz);
          if (total >= sum[next]) continue;
          sum[next] = total;
          before[next] = i;
          (waiting[Math.floor(total)] ??= []).push(next);
        }
      }
    }
    if (start !== end && before[end] < 0) return null;
    const cells = [end];
    while (cells[0] !== start) cells.unshift(before[cells[0]]);
    return cells.map(spot);
  };
}

/** Takes the corners out of a way. The first and the last place stay. */
export function smooth(points: Spot[]): Spot[] {
  let now = points;
  for (let k = 0; k < SMOOTH_TIMES; k++) {
    now = now.map((p, i) => {
      const a = now[i - 1], b = now[i + 1];
      return a && b ? { x: (a.x + 2 * p.x + b.x) / 4, z: (a.z + 2 * p.z + b.z) / 4 } : p;
    });
  }
  return now;
}

/** The place after some metres on the way. */
export function measure(points: Spot[]) {
  const sums = [0];
  for (let i = 1; i < points.length; i++) sums.push(sums[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  const length = sums[sums.length - 1];
  const at = (metres: number): Spot => {
    const m = Math.min(Math.max(metres, 0), length);
    const i = Math.max(1, sums.findIndex((s) => s >= m));
    const a = points[i - 1], b = points[i] ?? a;
    const part = (m - sums[i - 1]) / ((sums[i] ?? 0) - sums[i - 1] || 1);
    return { x: a.x + (b.x - a.x) * part, z: a.z + (b.z - a.z) * part };
  };
  return { length, at };
}
