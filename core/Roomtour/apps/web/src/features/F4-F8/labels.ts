export type LabelBox = { x: number; y: number; w: number; h: number };
const GAP = 2;
const near = (a: LabelBox, b: LabelBox) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + GAP;
const space = (a: LabelBox, b: LabelBox) => (a.h + b.h) / 2 + GAP;

/** A room that is partly behind a wall gives its place to a room that shows. */
export const giveWay = <T extends LabelBox & { partly: boolean }>(boxes: T[]): T[] =>
  boxes.filter((b) => !b.partly || !boxes.some((o) => !o.partly && near(o, b) && Math.abs(o.y - b.y) < space(o, b)));

/** Move labels down until none covers another one. x and y are the centre. Returns the new y of each box. */
export function spreadLabels(boxes: LabelBox[]): number[] {
  const placed: LabelBox[] = [];
  const result = boxes.map((b) => b.y);
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[a].y - boxes[b].y);
  for (const i of order) {
    const box = { ...boxes[i] };
    // `placed` is sorted from top to bottom, so one pass is enough.
    for (const p of placed) {
      if (near(p, box) && Math.abs(p.y - box.y) < space(p, box)) box.y = p.y + space(p, box);
    }
    result[i] = box.y;
    placed.push(box);
    placed.sort((a, b) => a.y - b.y);
  }
  return result;
}
