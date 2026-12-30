/**
 * The spaces between rooms that the reader leaves empty: a corridor, a lobby, the strip in
 * front of a wardrobe. Without a floor there, the 3D view shows a black hole in the home.
 *
 * The rooms cut the plan into a grid. An empty cell is inside the home when a room stops it
 * on both sides of one axis: left and right, or above and below. An empty corner of the
 * outline has open sky on two sides, so it stays outside.
 *
 * Centimetres in and out, like the rooms.
 */

export type Gap = { x: number; y: number; width: number; depth: number };

export function innerGaps(rooms: Gap[]): Gap[] {
  if (rooms.length === 0) return [];
  const xs = [...new Set(rooms.flatMap((r) => [r.x, r.x + r.width]))].sort((a, b) => a - b);
  const ys = [...new Set(rooms.flatMap((r) => [r.y, r.y + r.depth]))].sort((a, b) => a - b);
  const columns = xs.length - 1;
  const lines = ys.length - 1;

  // full[j][i]: a room covers the cell in column i and line j.
  const full = Array.from({ length: lines }, (_, j) =>
    Array.from({ length: columns }, (_, i) => {
      const cx = (xs[i] + xs[i + 1]) / 2;
      const cy = (ys[j] + ys[j + 1]) / 2;
      return rooms.some((r) => cx > r.x && cx < r.x + r.width && cy > r.y && cy < r.y + r.depth);
    })
  );

  const hits = (i: number, j: number, di: number, dj: number) => {
    for (let a = i + di, b = j + dj; a >= 0 && a < columns && b >= 0 && b < lines; a += di, b += dj) {
      if (full[b][a]) return true;
    }
    return false;
  };

  const inside = full.map((row, j) =>
    row.map((covered, i) => !covered && ((hits(i, j, -1, 0) && hits(i, j, 1, 0)) || (hits(i, j, 0, -1) && hits(i, j, 0, 1))))
  );

  // Join the cells of one line, then stack equal runs, so a corridor is one floor, not many.
  const runs: Gap[] = [];
  for (let j = 0; j < lines; j++) {
    for (let i = 0; i < columns; i++) {
      if (!inside[j][i]) continue;
      let end = i;
      while (end + 1 < columns && inside[j][end + 1]) end++;
      runs.push({ x: xs[i], y: ys[j], width: xs[end + 1] - xs[i], depth: ys[j + 1] - ys[j] });
      i = end;
    }
  }
  const gaps: Gap[] = [];
  for (const run of runs) {
    const above = gaps.find((g) => g.x === run.x && g.width === run.width && g.y + g.depth === run.y);
    if (above) above.depth += run.depth;
    else gaps.push({ ...run });
  }
  return gaps;
}
