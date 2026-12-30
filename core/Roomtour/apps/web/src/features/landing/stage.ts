/** Hour of the day (0 to 24), cloud and rain (0 to 1). */
export type Sky = { hour: number; cloud: number; rain: number };

/**
 * What the scroll says, shared with the 3D scene. It is a plain object and not
 * React state: it changes on every frame, and a render per frame would drop frames.
 */
export const stage = {
  /** 0 at the top of the page, 1 at the end. */
  progress: 0,
  /** How far the visitor turned the view by dragging, in radians. */
  turn: 0,
  dragging: false,
  /** The sky that is drawn now. */
  sky: { hour: 7.6, cloud: 0.2, rain: 0 } as Sky,
  /** How much of the house stands: 0 is only the floor plan, 1 is the finished house. house.tsx sets it. */
  built: 1,
  /** Asks the canvas for a new frame. The canvas sets it when it is ready. */
  redraw: () => {},
};

/** A row of a track: a moment of the scroll and its values. The movement stops at a `rest`. */
export type Row = { at: number; v: number[]; rest?: boolean };

/** Smooth values between the rows of a track. */
export function sample(track: Row[], p: number, still = false): number[] {
  const last = track.length - 1;
  if (p <= track[0].at) return track[0].v;
  if (p >= track[last].at) return track[last].v;
  const i = track.findIndex((row) => p < row.at);
  const [a, b] = [track[i - 1], track[i]];
  const span = b.at - a.at;
  const t = (p - a.at) / span;
  if (still) return t < 0.5 ? a.v : b.v;
  const slope = (n: number, k: number) =>
    track[n].rest || n === 0 || n === last ? 0 : (track[n + 1].v[k] - track[n - 1].v[k]) / (track[n + 1].at - track[n - 1].at);
  const [t2, t3] = [t * t, t * t * t];
  return a.v.map(
    (from, k) =>
      (2 * t3 - 3 * t2 + 1) * from + (t3 - 2 * t2 + t) * span * slope(i - 1, k) + (3 * t2 - 2 * t3) * b.v[k] + (t3 - t2) * span * slope(i, k),
  );
}

/** The middle of section `n` of landing-screen.tsx. Section 0 is the first screen, 100dvh high, the others 140dvh. */
const SECTIONS = 11;
export const middle = (n: number) => (n === 0 ? 0 : n === SECTIONS ? 1 : (120 + 140 * (n - 1)) / (140 * SECTIONS));
/** A moment between two sections. */
const between = (n: number, part: number) => middle(n) + (middle(n + 1) - middle(n)) * part;

/** The moment the camera reaches the front door and leaves its circle around the house. */
export const AT_DOOR = middle(8);

/** `built` when the ground floor is ready and nothing is on top of it. */
export const OPEN = 0.36;

/**
 * How much of the house stands. The first scroll folds it to its floor plan. At section 1 the plan
 * lies flat, and the ground floor rises from it. It stays open for the sunlight and the room sizes,
 * and then the upper floor and the roof close it. With less motion there are only still pictures.
 */
export function builtAt(p: number, still = false): number {
  if (still) {
    if (p < between(0, 0.5) || p > between(3, 0.5)) return 1;
    return p < between(1, 0.5) ? 0.27 : OPEN;
  }
  const [plan, close] = [middle(1), between(3, 0.2)];
  if (p < plan) return Math.max(0, 1 - p / between(0, 0.65));
  if (p < close) return Math.min(1, (p - plan) / (between(1, 0.55) - plan)) * OPEN;
  return OPEN + (1 - OPEN) * Math.min(1, (p - close) / (between(3, 0.85) - close));
}

/** How clear the labels with the room sizes are, from 0 to 1. */
export function labelsAt(p: number, still = false): number {
  if (still) return p > between(2, 0.5) && p < between(3, 0.5) ? 1 : 0;
  const ramp = (from: number, to: number) => Math.min(1, Math.max(0, (p - from) / (to - from)));
  return ramp(between(2, 0.7), between(2, 0.88)) * (1 - ramp(between(3, 0.12), between(3, 0.22)));
}

/** Outside, one full circle: angle (degrees, 0 is the street side), distance, height, and the point it looks at. */
export const ORBIT: Row[] = [
  { at: 0, v: [34, 22, 2.3, 0.4, 1.7, 0], rest: true },
  // Over the floor plan, from the street side, so the room names are easy to read.
  { at: middle(1), v: [6, 13, 19, 0.4, 0, 1.5], rest: true },
  { at: middle(2), v: [-26, 15, 16.5, -0.9, 0, 0.6], rest: true },
  { at: middle(3), v: [-3, 9.5, 21, 0.4, 0, 1.5], rest: true },
  { at: middle(4), v: [-158, 20.5, 7.5, 0, 2, 0], rest: true },
  { at: middle(5), v: [-313, 21, 2.4, -0.6, 2.6, 0], rest: true },
  { at: middle(6), v: [-351, 20.5, 1.7, -0.4, 4.6, 0], rest: true },
  { at: middle(7), v: [-373, 18.5, 2.6, 0, 2.4, 0], rest: true },
  { at: AT_DOOR, v: [-349.56, 9.66, 1.6, 1.75, 1.6, 0], rest: true },
];

/** Inside: the place of the camera, then the point it looks at. */
export const INSIDE: Row[] = [
  { at: AT_DOOR, v: [1.75, 1.6, 9.5, 1.75, 1.6, 0], rest: true },
  { at: between(8, 0.42), v: [1.75, 1.6, 4.4, 1.5, 1.5, -1] },
  { at: between(8, 0.66), v: [1.6, 1.6, 2.5, -2, 1.4, 1.6] },
  { at: between(8, 0.82), v: [0.6, 1.6, 2.1, -3.4, 1.2, 1.4] },
  { at: middle(9), v: [0.3, 1.6, 3.8, -3.6, 1.0, 0.6], rest: true },
  { at: between(9, 0.42), v: [-0.5, 1.6, 1.2, -0.8, 1.3, -3.4] },
  { at: between(9, 0.7), v: [-0.45, 1.6, -1.1, -0.6, 1.2, -4.4] },
  { at: middle(10), v: [1.4, 1.6, -1.6, -1.6, 0.95, -3.6], rest: true },
  { at: between(10, 0.5), v: [-0.6, 1.6, -1.75, -4.4, 1.05, -3.2] },
  { at: 1, v: [-2.4, 1.6, -2.0, -5.1, 1.0, -3.9], rest: true },
];

/** Hour, cloud and rain. Hours above 24 are the next day. */
export const SKY: Row[] = [
  { at: 0, v: [7.6, 0.2, 0], rest: true },
  { at: middle(1), v: [8.4, 0.15, 0], rest: true },
  // The sun crosses the sky while the card is on the screen.
  { at: between(1, 0.75), v: [8.6, 0.1, 0], rest: true },
  { at: between(2, 0.6), v: [15.6, 0.1, 0], rest: true },
  { at: middle(3), v: [15.8, 0.15, 0], rest: true },
  { at: middle(4), v: [16.5, 0.85, 0], rest: true },
  { at: middle(5), v: [17.5, 0.2, 0], rest: true },
  { at: middle(6), v: [21.5, 0.08, 0], rest: true },
  { at: middle(7), v: [33.5, 1, 1], rest: true },
  { at: AT_DOOR, v: [35, 0.6, 0.12], rest: true },
  { at: middle(9), v: [40.2, 0.1, 0], rest: true },
  { at: middle(10), v: [42.6, 0.1, 0], rest: true },
  { at: 1, v: [44.5, 0.1, 0], rest: true },
];

/** The clock of the sunlight scene. */
export function sunAt(p: number, still = false): string {
  const quarters = Math.round((sample(SKY, p, still)[0] % 24) * 4);
  const time = `${String(Math.floor(quarters / 4)).padStart(2, "0")}:${String((quarters % 4) * 15).padStart(2, "0")}`;
  return `${time} · ${quarters < 46 ? "Morning" : quarters < 54 ? "Midday" : "Afternoon"}`;
}

/** Higher than this, the camera looks down and the logo lies on the dark lawn. */
const LOOKS_DOWN = 13;
/** At the front door the logo lies on the shade under the balcony, until the camera is inside. */
const INDOORS = between(8, 0.42);

/** True when the view behind the header is light enough for the dark logo: daytime, no rain, no shade. */
export function isBright(p: number, still = false): boolean {
  const [hour, , rain] = sample(SKY, p, still);
  const time = hour % 24;
  if (time < 6.5 || time > 17 || rain > 0.3) return false;
  if (p > middle(7)) return p > INDOORS;
  return sample(ORBIT, p, still)[2] < LOOKS_DOWN;
}
