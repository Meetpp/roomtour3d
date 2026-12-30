import type { Tokens } from "../plan-to-home/parts/three/use-tokens";

// The paints are data: a buyer selects one, and the copy saves its value. They are not screen colours.

export const PAINTS = [
  { id: "ivory", hex: "#f4eedd" }, { id: "chalk", hex: "#e9e9e4" }, { id: "sand", hex: "#dcc7a1" },
  { id: "peach", hex: "#efc3a4" }, { id: "terracotta", hex: "#c0714f" }, { id: "rose", hex: "#d9a5a7" },
  { id: "sage", hex: "#a9b89a" }, { id: "olive", hex: "#7d8059" }, { id: "sky", hex: "#a9c8dc" },
  { id: "denim", hex: "#5d7f9f" }, { id: "lavender", hex: "#b9b0d3" }, { id: "slate", hex: "#6e7680" },
  { id: "white", hex: "#f7f6f2" }, { id: "stone", hex: "#d8d2c6" }, { id: "greige", hex: "#c9bfb0" },
  { id: "mustard", hex: "#d2a24c" }, { id: "forest", hex: "#4f6353" }, { id: "midnight", hex: "#3a475a" },
] as const;

export const FINISHES = ["wood", "herringbone", "marble", "tile", "darkWood", "terrazzo", "concrete", "terracotta",
  "paleOak", "darkHerringbone", "carpetCream", "carpetNavy", "travertine", "blackMarble", "blueTiles", "checkTiles"] as const;
export type Finish = (typeof FINISHES)[number];

/** Fired clay: the brick wall and the clay floor. */
export const CLAY = ["#a9674c", "#96573f", "#b87a5c"] as const;

/** The sky outside at night, from high up to the horizon, and the light of the moon. */
export const NIGHT = { high: "#04060d", low: "#0d1526", ground: "#05070d", moon: "#f3efe0", spots: "#c9c6bb", light: "#9db4dd" } as const;

/** The sky outside by day, from high up to the horizon. "low" is for a low sun. */
export const DAY = { high: "#2f629c", horizon: "#86a9c6", low: "#c79768", ground: "#4c5a45", hills: "#5f7a82", sun: "#fffaf0", glow: "#ffe2a8" } as const;

/** The sky with clouds, from high up to the horizon. "light" and "dark" are the two sides of a cloud. */
export const CLOUDS = {
  cloudy: { high: "#8793a0", low: "#c3c9ce", light: "#d9dde0", dark: "#7b8691", ground: "#5a6058" },
  rain: { high: "#49525d", low: "#7b8691", light: "#8c96a0", dark: "#3d454f", ground: "#3a3f3b" },
} as const;

/** Outside: the land, the street and the open sky. `from` and `to` say how much of the sky has clouds. */
export const OPEN_AIR = {
  grass: ["#7d8557", "#8f9465", "#6a7348"], leaf: ["#66764a", "#7b8a57", "#53633d"], trim: "#f3efe6", bark: "#6b5a49",
  asphalt: "#5b5c5e", paving: "#a9a39a", line: "#dedbd2",
  room: "#1c2226", curtain: "#d9d1c2", blind: "#b9b6ae", evening: "#e0a878", sun: "#fff6df", tail: "#a3231f",
  houses: ["#efe6d3", "#e3d3b8", "#d9c3a5", "#e8e4dc", "#cfd3cf", "#dcb79b", "#c9b8a6"],
  cars: ["#e9e9e6", "#7c1f22", "#2c3f57", "#8d9296", "#25282b"],
  skies: {
    sunny: { high: "#4a7fb8", low: "#d3dfe5", light: "#ffffff", dark: "#c3ccd6", land: "#6f7a5c", from: 0.5, to: 0.64 },
    cloudy: { high: "#8d99a5", low: "#c9ced1", light: "#dde1e3", dark: "#828d98", land: "#6a7062", from: 0.3, to: 0.52 },
    rain: { high: "#5a646e", low: "#8d969d", light: "#8f99a2", dark: "#454e58", land: "#4b5049", from: 0.26, to: 0.5 },
  },
} as const;

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
/** From 0, black, to 1, white. */
export const brightness = (hex: string) => channels(hex).reduce((a, b) => a + b, 0) / 3 / 255;
/** The same colour, darker (below 1) or lighter (above 1). */
export const shade = (hex: string, by: number) => toHex(channels(hex).map((v) => v * by));

const tint = (hex: string, by: number[]) => toHex(channels(hex).map((v, i) => v * by[i]));
export const mix = (a: string, b: string, part: number) => toHex(channels(a).map((v, i) => v + (channels(b)[i] - v) * part));

/** Every colour of the 3D view. All of them come from the tokens in globals.css (DESIGN.md section 10). */
export function palette(k: Tokens) {
  const warm = k["--mat-floor-warm"], cool = k["--mat-floor-cool"], soft = k["--mat-floor-soft"], stone = k["--mat-wall-shaded"];
  return {
    wall: k["--mat-wall"], outside: stone, wallTop: shade(stone, 0.35), slab: shade(stone, 0.75),
    ground: shade(k["--mat-bounce"], 0.8), door: shade(warm, 0.75), frame: k["--mat-sky"], glass: k["--mat-glass"],
    bad: k["--destructive"], selected: k["--accent"], wind: k["--accent-3"], north: k["--foreground"],
    sun: shade(warm, 1.35), rain: k["--mat-glass"],
    fabric: shade(cool, 0.65), fabricLight: shade(cool, 0.8), linen: k["--mat-wall"], blanket: soft,
    wood: warm, woodDark: shade(warm, 0.6), white: k["--mat-sky"], metal: shade(cool, 0.7), black: shade(cool, 0.18), custom: soft,
    tile: cool, marble: k["--mat-sky"],
    daylight: k["--mat-key"], lamp: mix(k["--mat-key"], shade(warm, 1.35), 0.14), brass: tint(warm, [1.1, 1.08, 0.72]), lowSun: shade(warm, 1.35), sky: k["--mat-sky"], earth: k["--mat-bounce"],
  };
}
export type Palette = ReturnType<typeof palette>;
