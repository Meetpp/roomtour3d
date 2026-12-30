/** The shape and the detail of a clip (F10). */
export type Shape = "landscape" | "portrait" | "square";
/** "quick" shows the simple 3D view. The other two follow the light, as the still photo does. */
export type Detail = "quick" | "photo" | "best";

/** Width and height, for a short side of 1. */
const SIDES: Record<Shape, [number, number]> = { landscape: [16 / 9, 1], portrait: [1, 16 / 9], square: [1, 1] };
/** The points of the short side. Each point of a photo needs time. */
const SHORT: Record<Detail, number> = { quick: 1080, photo: 720, best: 1080 };

export function sizeOf(shape: Shape, detail: Detail) {
  const [width, height] = SIDES[shape].map((side) => side * SHORT[detail]);
  return { width, height };
}

/** The minutes that are left, from the time until now and the part that is ready. Null: too early to know. */
export const minutesLeft = (ms: number, part: number) => (part < 0.03 ? null : Math.ceil((ms * (1 - part)) / part / 60_000));
