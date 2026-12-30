import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { CLAY, CLOUDS, DAY, mix, NIGHT, shade, type Finish, type Palette } from "./materials.ts";
import { type ART_MODELS, type ModelStyle } from "./models.ts";

// Real materials, and the few shapes that all furniture and wall designs are made of.
// Every shape has its texture position in metres, so the grain has the same size on each item.

const PATH = "/3d";
/** The width in metres that one photo shows. */
const METRES = {
  oak: 0.8, walnut: 1, fabric: 0.3, planks: 1.9, darkPlanks: 1.9, paleOak: 1.9, herringbone: 1.6, darkHerringbone: 1.6, carpetCream: 1.7, carpetNavy: 1.2, blueTiles: 1, checkTiles: 2.1, travertine: 1.6, blackMarble: 1.6, greenOnyx: 1.8, plaster: 1.5, rattan: 0.5, grassPaper: 0.9, oldBrick: 1.5, stoneWall: 2, whiteBrick: 1.55, leather: 0.6, terrazzo: 1.2,
};
export type Photo = keyof typeof METRES;
type ModelName = ModelStyle | keyof typeof ART_MODELS | "plant" | "vase" | "tableLamp";

// One time for the page, also when the 3D view opens again.
const textures = new Map<string, THREE.Texture>();
const models = new Map<string, THREE.Group | null>();
/** A photo that has arrived, or the name of a model. */
type Asset = THREE.Texture | ModelName;
const waiting = new Set<(asset: Asset) => void>();
const tell = (asset: Asset) => waiting.forEach((f) => f(asset));

function photo(name: Photo, normal: boolean) {
  const key = normal ? `${name}-normal` : name;
  let map = textures.get(key);
  if (!map) {
    const done = () => { coming.delete(map!); tell(map!); };
    map = new THREE.TextureLoader().load(`${PATH}/materials/${key}.webp`, done, undefined, done);
    coming.add(map);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.setScalar(1 / METRES[name]);
    map.anisotropy = 8;
    if (!normal) map.colorSpace = THREE.SRGBColorSpace;
    textures.set(key, map);
  }
  return map;
}

/** Tell a view when a photo or a model has arrived. */
export function onAssets(f: (asset: Asset) => void) {
  waiting.add(f);
  return () => void waiting.delete(f);
}
/** The files that are on their way. */
const coming = new Set<THREE.Texture | ModelName>();
export const assetsReady = () => coming.size === 0;

/** A fixed sequence, so that a drawing looks the same each time. */
export const sequence = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export function drawn(size: number, metres: number, draw: (g: CanvasRenderingContext2D, random: () => number) => void, seed = 7) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!, sequence(seed));
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.setScalar(1 / metres);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

let night: THREE.CanvasTexture | undefined;
/** All directions of a clear night: the moon is in the direction of +x, a little above the horizon. */
export function nightSky() {
  if (night) return night;
  const canvas = document.createElement("canvas"), w = (canvas.width = 4096), h = (canvas.height = 2048), degree = w / 360;
  const g = canvas.getContext("2d")!, random = sequence(11), sky = g.createLinearGradient(0, 0, 0, h / 2);
  sky.addColorStop(0, NIGHT.high);
  sky.addColorStop(0.7, NIGHT.high);
  sky.addColorStop(1, NIGHT.low);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h / 2);
  g.fillStyle = NIGHT.ground;
  g.fillRect(0, h / 2, w, h / 2);
  g.fillStyle = NIGHT.moon;
  // Most stars are low, because a person looks at them through a window.
  for (let i = 0; i < 3600; i++) {
    g.globalAlpha = 0.15 + random() ** 2 * 0.85;
    g.beginPath();
    g.arc(random() * w, h / 2 - 4 - random() ** 1.7 * (h / 2), 0.7 + random() ** 8 * 1.6, 0, 7);
    g.fill();
  }
  const x = w / 2, y = h / 2 - 4.4 * degree, r = 1.3 * degree;
  const glow = g.createRadialGradient(x, y, r, x, y, r * 5);
  glow.addColorStop(0, NIGHT.light);
  glow.addColorStop(1, "transparent");
  g.globalAlpha = 0.35;
  g.fillStyle = glow;
  g.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
  const disc = (dx: number, dy: number, size: number, colour: string, alpha: number) => {
    g.globalAlpha = alpha;
    g.fillStyle = colour;
    g.beginPath();
    g.arc(x + dx * r, y + dy * r, size * r, 0, 7);
    g.fill();
  };
  disc(0, 0, 1, NIGHT.moon, 1);
  for (const [dx, dy, size] of [[-0.3, -0.3, 0.3], [0.2, -0.05, 0.22], [-0.25, 0.35, 0.18], [0.45, 0.4, 0.14], [0.35, -0.5, 0.12]]) disc(dx, dy, size, NIGHT.spots, 0.7);
  night = new THREE.CanvasTexture(canvas);
  night.mapping = THREE.EquirectangularReflectionMapping;
  night.colorSpace = THREE.SRGBColorSpace;
  return night;
}

let dayTexture: THREE.CanvasTexture | undefined, dayAltitude = NaN;
/** All directions of a clear day: the sun is in the direction of +x, at this height in degrees. */
export function daySky(altitude: number) {
  altitude = Math.round(altitude);
  if (dayTexture && dayAltitude === altitude) return dayTexture;
  dayTexture?.dispose();
  dayAltitude = altitude;
  const canvas = document.createElement("canvas"), w = (canvas.width = 4096), h = (canvas.height = 2048), degree = w / 360;
  const g = canvas.getContext("2d")!, sky = g.createLinearGradient(0, 0, 0, h / 2);
  sky.addColorStop(0, DAY.high);
  sky.addColorStop(0.72, DAY.high);
  sky.addColorStop(1, mix(DAY.low, DAY.horizon, Math.min(1, Math.max(0, altitude / 14))));
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h / 2);
  // Two lines of far trees, then the land. The air makes the far things pale.
  const random = sequence(5);
  for (const [colour, top, size] of [[DAY.hills, 1.1, 1.6], [mix(DAY.hills, DAY.ground, 0.6), 0.2, 1]] as const) {
    g.fillStyle = colour;
    g.beginPath();
    for (let x = 0; x < w; x += degree * size) g.ellipse(x, h / 2 - (top - 1) * degree, degree * size, degree * (0.5 + random() * 0.8), 0, 0, 7);
    g.fill();
  }
  const land = g.createLinearGradient(0, h / 2 + degree, 0, h / 2 + degree * 14);
  land.addColorStop(0, mix(DAY.hills, DAY.ground, 0.6));
  land.addColorStop(1, DAY.ground);
  g.fillStyle = land;
  g.fillRect(0, h / 2 + degree * 0.6, w, h / 2);
  const x = w / 2, y = h / 2 - altitude * degree, r = 1.1 * degree;
  const glow = g.createRadialGradient(x, y, 0, x, y, r * 11);
  glow.addColorStop(0, DAY.sun);
  glow.addColorStop(0.09, DAY.sun);
  glow.addColorStop(0.12, `${DAY.glow}90`);
  glow.addColorStop(0.35, `${DAY.glow}30`);
  glow.addColorStop(1, `${DAY.glow}00`);
  g.fillStyle = glow;
  g.fillRect(x - r * 11, y - r * 11, r * 22, Math.min(r * 22, h / 2 - y + r * 11));
  dayTexture = new THREE.CanvasTexture(canvas);
  dayTexture.mapping = THREE.EquirectangularReflectionMapping;
  dayTexture.colorSpace = THREE.SRGBColorSpace;
  return dayTexture;
}

const greySkies = new Map<keyof typeof CLOUDS, THREE.CanvasTexture>();
/** All directions of a day with clouds. The sun does not show. */
export function greySky(kind: keyof typeof CLOUDS) {
  const made = greySkies.get(kind);
  if (made) return made;
  const c = CLOUDS[kind], canvas = document.createElement("canvas"), w = (canvas.width = 2048), h = (canvas.height = 1024), half = h / 2;
  const g = canvas.getContext("2d")!, random = sequence(23), sky = g.createLinearGradient(0, 0, 0, half);
  sky.addColorStop(0, c.high);
  sky.addColorStop(1, c.low);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, half);
  for (let i = 0; i < 260; i++) {
    // Clouds near the horizon are far away, so they are small and flat.
    const near = random(), y = half * (0.94 - near * 0.9), size = 24 + near * 150, x = random() * w;
    const soft = g.createRadialGradient(0, 0, 0, 0, 0, size), colour = random() < 0.55 ? c.light : c.dark;
    soft.addColorStop(0, `${colour}66`);
    soft.addColorStop(1, `${colour}00`);
    g.fillStyle = soft;
    // Also one turn further, so the sky has no seam.
    for (const dx of [-w, 0, w]) {
      g.setTransform(1.8, 0, 0, 0.45, x + dx, y);
      g.fillRect(-size, -size, size * 2, size * 2);
    }
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = c.ground;
  g.fillRect(0, half, w, half);
  const map = new THREE.CanvasTexture(canvas);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.colorSpace = THREE.SRGBColorSpace;
  greySkies.set(kind, map);
  return map;
}

function veins(g: CanvasRenderingContext2D, random: () => number, size: number, colour: string, count: number) {
  g.strokeStyle = colour;
  for (let i = 0; i < count; i++) {
    g.globalAlpha = 0.12 + random() * 0.33;
    g.lineWidth = 0.5 + random() * random() * 7;
    g.filter = `blur(${random() * 3}px)`;
    g.beginPath();
    let x = random() * size * 1.4 - size * 0.3, y = -10;
    g.moveTo(x, y);
    while (y < size) {
      const px = x, py = y;
      x += (random() - 0.36) * 80;
      y += 24 + random() * 60;
      g.quadraticCurveTo(px, py + (y - py) * 0.3, (px + x) / 2, (py + y) / 2);
    }
    g.stroke();
  }
  g.globalAlpha = 1;
  g.filter = "none";
}

/** The threads of woven cloth. */
function threads(g: CanvasRenderingContext2D, random: () => number, size: number, colour: string, strength: number) {
  g.fillStyle = colour;
  for (let i = 0; i < size; i += 2) {
    g.globalAlpha = random() * strength;
    g.fillRect(i, 0, 1, size);
    g.globalAlpha = random() * strength;
    g.fillRect(0, i, size, 1);
  }
  g.globalAlpha = 1;
}

/** Poured concrete or plaster: soft spots in one colour. */
function clouds(g: CanvasRenderingContext2D, random: () => number, size: number, colour: string, over = false) {
  g.fillStyle = colour;
  if (!over) g.fillRect(0, 0, size, size);
  for (let i = 0; i < 420; i++) {
    const x = random() * size, y = random() * size, r = 14 + random() * 110;
    g.globalAlpha = 0.03 + random() * 0.08;
    g.fillStyle = shade(colour, random() < 0.5 ? 0.78 : 1.2);
    g.filter = `blur(${r * 0.35}px)`;
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
      if (Math.abs(x + dx - size / 2) > size / 2 + r * 2 || Math.abs(y + dy - size / 2) > size / 2 + r * 2) continue;
      g.beginPath(); g.ellipse(x + dx, y + dy, r, r * 0.6, i, 0, 7); g.fill();
    }
  }
  g.filter = "none";
  g.globalAlpha = 1;
}

/** Square tiles of some colours with a joint between them. */
function tiles(g: CanvasRenderingContext2D, random: () => number, n: number, colours: readonly string[], joint: string, gap: number) {
  const s = 1024 / n;
  g.fillStyle = joint;
  g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < n * n; i++) {
    const x = (i % n) * s, y = Math.floor(i / n) * s;
    g.fillStyle = shade(colours[Math.floor(random() * colours.length)], 0.94 + random() * 0.14);
    g.beginPath(); g.roundRect(x + gap / 2, y + gap / 2, s - gap, s - gap, 5); g.fill();
    for (let k = 0; k < 40; k++) {
      g.globalAlpha = random() * 0.12;
      g.fillStyle = shade(colours[0], random() < 0.5 ? 0.6 : 1.4);
      g.fillRect(x + gap + random() * (s - gap * 2 - 30), y + gap + random() * (s - gap * 2 - 8), 4 + random() * 26, 1 + random() * 5);
    }
    g.globalAlpha = 1;
  }
}

type Look = THREE.MeshStandardMaterialParameters;

/** The floors with a real photo, how rough they are, and how deep the relief is. */
const REAL_FLOORS: Partial<Record<Finish, [Photo, number, number]>> = {
  wood: ["planks", 0.42, 0.5], paleOak: ["paleOak", 0.45, 0.5], darkWood: ["darkPlanks", 0.4, 0.5],
  herringbone: ["herringbone", 0.38, 0.5], darkHerringbone: ["darkHerringbone", 0.35, 0.5],
  carpetCream: ["carpetCream", 1, 1], carpetNavy: ["carpetNavy", 1, 1],
  terrazzo: ["terrazzo", 0.2, 0.2], travertine: ["travertine", 0.25, 0.3], blackMarble: ["blackMarble", 0.08, 0.2],
  blueTiles: ["blueTiles", 0.2, 0.6], checkTiles: ["checkTiles", 0.12, 0.4],
};

export class Kit {
  private all = new Map<string, THREE.Material>();
  readonly c: Palette;
  constructor(c: Palette) {
    this.c = c;
  }

  make<T extends THREE.Material>(key: string, create: () => T): T {
    let m = this.all.get(key) as T | undefined;
    if (!m) this.all.set(key, (m = create()));
    return m;
  }
  private std = (key: string, look: () => Look) => this.make(key, () => new THREE.MeshStandardMaterial(look()));

  paint = (hex: string, roughness = 0.85) => this.std(`paint${hex}${roughness}`, () => ({ color: hex, roughness }));
  flat = (hex: string) => this.make(`flat${hex}`, () => new THREE.MeshBasicMaterial({ color: hex }));
  wood = (kind: "oak" | "walnut" = "oak") => this.std(kind, () => ({
    map: photo(kind, false), normalMap: photo(kind, true), normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.55,
  }));
  fabric = (hex: string) => this.std(`fabric${hex}`, () => ({
    normalMap: photo("fabric", true), normalScale: new THREE.Vector2(0.8, 0.8), roughness: 1, side: THREE.DoubleSide,
    // Tweed: threads of a lighter and a darker colour in both directions.
    map: drawn(512, 0.32, (g, random) => {
      g.fillStyle = shade(hex, 1.04);
      g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 9000; i++) {
        g.globalAlpha = 0.12 + random() * 0.4;
        g.fillStyle = shade(hex, random() < 0.5 ? 0.7 : 1.3);
        const along = i % 2 === 0, l = 5 + random() * 26, t = 1.5 + random() * 2;
        g.fillRect(random() * 512, random() * 512, along ? l : t, along ? t : l);
      }
      g.globalAlpha = 1;
    }),
  }));
  leather = (hex: string) => this.paint(hex, 0.5);
  gloss = (hex: string) => this.paint(hex, 0.18);
  brass = () => this.std("brass", () => ({ color: this.c.brass, metalness: 1, roughness: 0.32 }));
  steel = () => this.std("steel", () => ({ color: this.c.tile, metalness: 1, roughness: 0.25 }));
  black = () => this.paint(this.c.black, 0.35);
  mirror = () => this.std("mirror", () => ({ color: this.c.white, metalness: 1, roughness: 0.03 }));
  /** True if a material of this view shows the photo. */
  uses = (photo: THREE.Texture) => [...this.all.values()].some((m) => m instanceof THREE.MeshStandardMaterial && (m.map === photo || m.normalMap === photo));
  /** False while a photo or a model of this view is still on its way. */
  ready = () => ![...coming].some((x) => (typeof x === "string" ? this.models.has(x) : this.uses(x)));
  private on = true;
  /** Switch the lamps. With no power their glass is only white. */
  switchLamps(on: boolean) {
    this.on = on;
    for (const m of this.all.values()) if (m instanceof THREE.MeshStandardMaterial && m.userData.glow) m.emissiveIntensity = on ? m.userData.glow : 0;
  }
  /** A lamp or a light strip. It shines, but it does not light the room. */
  glow = (strength = 2.2, key = `glow${strength}`, look: Look = {}) => this.make(key, () => {
    const m = new THREE.MeshStandardMaterial({ color: this.c.lamp, emissive: this.c.lamp, emissiveIntensity: this.on ? strength : 0, ...look });
    m.userData.glow = strength;
    return m;
  });
  glass = () => this.std("glass", () => ({ color: this.c.glass, transparent: true, opacity: 0.16, roughness: 0.04, metalness: 0.1, depthWrite: false }));
  /** The glass of a window. It has no colour, so the view is the same with one sheet, two sheets or none. */
  pane = () => this.std("pane", () => ({ color: this.c.white, transparent: true, opacity: 0.04, roughness: 0.04, depthWrite: false }));
  /** A wine glass. */
  crystal = () => this.std("crystal", () => ({ color: this.c.white, transparent: true, opacity: 0.2, roughness: 0.02, side: THREE.DoubleSide, depthWrite: false }));
  /** Curtain cloth with a woven pattern of long loops. */
  lattice = (hex: string) => this.std(`lattice${hex}`, () => ({
    roughness: 0.95, side: THREE.DoubleSide, normalMap: photo("fabric", true),
    map: drawn(512, 0.3, (g, random) => {
      g.fillStyle = shade(hex, 0.86);
      g.fillRect(0, 0, 512, 512);
      threads(g, random, 512, hex, 0.5);
      g.strokeStyle = shade(hex, 1.16);
      g.lineWidth = 11;
      g.globalAlpha = 0.6;
      for (let i = -1; i < 5; i++) for (const s of [-1, 1]) {
        // Two waves that cross make the loops.
        g.beginPath();
        for (let y = 0; y <= 512; y += 8) g.lineTo(i * 128 + 64 + s * Math.sin((y / 256) * Math.PI * 2) * 46, y);
        g.stroke();
      }
    }),
  }));
  /** An old rug with worn places. */
  worn = (hex: string) => this.std(`worn${hex}`, () => ({
    roughness: 1, normalMap: photo("fabric", true), normalScale: new THREE.Vector2(1.6, 1.6),
    map: drawn(1024, 2.4, (g, random) => {
      // Soft pale and dark places first, then the broken threads.
      clouds(g, random, 1024, hex);
      clouds(g, random, 1024, hex, true);
      for (let i = 0; i < 4200; i++) {
        g.globalAlpha = 0.06 + random() * 0.24;
        g.fillStyle = shade(hex, random() < 0.5 ? 0.6 : 1.35);
        const x = random() * 1024, y = random() * 1024, along = random() < 0.5, l = 20 + random() * 130, t = 1 + random() * 9;
        g.fillRect(x, y, along ? l : t, along ? t : l);
      }
      threads(g, random, 1024, shade(hex, 0.8), 0.25);
    }),
  }));
  sheer = () => this.std("sheer", () => ({ color: this.c.white, transparent: true, opacity: 0.32, roughness: 1, side: THREE.DoubleSide, depthWrite: false, userData: { live: true } }));
  marble = (dark = false) => this.std(`marble${dark}`, () => ({
    roughness: 0.16,
    map: drawn(1024, 1.6, (g, random) => {
      g.fillStyle = dark ? shade(this.c.outside, 0.5) : this.c.daylight;
      g.fillRect(0, 0, 1024, 1024);
      veins(g, random, 1024, dark ? this.c.daylight : shade(this.c.outside, 0.62), 26);
    }),
  }));

  private photoLook = (name: Photo, roughness = 0.42, relief = 0.5): Look => ({ map: photo(name, false), normalMap: photo(name, true), normalScale: new THREE.Vector2(relief, relief), roughness });
  /** A real surface for a wall. `tint` is the paint on it. */
  surface = (name: Photo, roughness: number, tint = this.c.white) => this.std(`surface-${name}${tint}`, () => ({ ...this.photoLook(name, roughness, 1), color: tint }));

  /** Smooth grey plaster, as poured concrete. */
  concrete = () => this.std("concrete", () => ({ roughness: 0.8, map: drawn(1024, 2.6, (g, random) => clouds(g, random, 1024, shade(this.c.outside, 0.82))) }));

  /** Wallpaper with leaves, in tones of the paint. */
  wallpaper = (hex: string) => this.std(`wallpaper${hex}`, () => ({
    roughness: 0.92,
    map: drawn(1024, 1.3, (g, random) => {
      g.fillStyle = shade(hex, 0.97);
      g.fillRect(0, 0, 1024, 1024);
      const branch = (x: number, y: number, turn: number, long: number, ink: string) => {
        g.save();
        g.translate(x, y);
        g.rotate(turn);
        g.strokeStyle = g.fillStyle = ink;
        g.lineWidth = 4;
        g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(26, -long / 2, 0, -long); g.stroke();
        for (let i = 1; i <= 8; i++) for (const s of [-1, 1]) {
          const t = i / 8, size = 58 * Math.sin(0.5 + t * 2.3);
          g.beginPath();
          g.ellipse(26 * 2 * t * (1 - t) + s * size * 0.62, -long * t - size * 0.3, size * 0.75, size * 0.24, s * -0.6, 0, 7);
          g.fill();
        }
        g.restore();
      };
      for (let i = 0; i < 26; i++) {
        const x = (i % 5) * 205 + (Math.floor(i / 5) % 2) * 100, y = Math.floor(i / 5) * 205 + 60, turn = (random() - 0.5) * 1.8, long = 190 + random() * 90;
        const ink = shade(hex, [0.72, 0.84, 1.12][i % 3]);
        // The same branch on the other side of the edge, so the paper has no seam.
        for (const dx of [-1024, 0, 1024]) for (const dy of [-1024, 0, 1024]) branch(x + dx, y + dy, turn, long, ink);
      }
    }),
  }));

  /** A woven rug with a frame and a star in the middle. The drawing covers the whole rug. */
  pattern = (hex: string) => this.std(`pattern${hex}`, () => ({
    roughness: 1,
    map: drawn(1024, 1, (g, random) => {
      const light = shade(this.c.linen, 0.95), dark = shade(hex, 0.5), mid = shade(hex, 1.25);
      const frame = (inset: number, colour: string) => { g.fillStyle = colour; g.fillRect(inset, inset, 1024 - 2 * inset, 1024 - 2 * inset); };
      const star = (x: number, y: number, r: number, colour: string) => {
        g.fillStyle = colour;
        g.beginPath();
        for (let k = 0; k < 16; k++) g.lineTo(x + Math.cos((k * Math.PI) / 8) * (k % 2 ? r * 0.62 : r), y + Math.sin((k * Math.PI) / 8) * (k % 2 ? r * 0.62 : r));
        g.fill();
      };
      frame(0, light); frame(14, dark); frame(30, hex); frame(118, light); frame(128, dark); frame(142, hex);
      for (let i = 0; i < 12; i++) {
        const at = 74 + i * 79.6;
        for (const [x, y] of [[at, 74], [at, 950], [74, at], [950, at]]) { star(x, y, 32, light); star(x, y, 17, dark); }
      }
      for (let i = 0; i < 7; i++) for (let k = 0; k < 7; k++) star(200 + i * 104, 200 + k * 104, 20, (i + k) % 2 ? mid : dark);
      star(512, 512, 300, dark); star(512, 512, 274, light); star(512, 512, 236, mid); star(512, 512, 150, dark); star(512, 512, 118, light); star(512, 512, 56, hex);
      // Old wool is not even.
      for (let i = 0; i < 1024; i += 2) { g.globalAlpha = random() * 0.16; g.fillStyle = random() < 0.5 ? light : dark; g.fillRect(0, i, 1024, 2); }
      g.globalAlpha = 1;
    }),
  }));

  floor = (finish: Finish) => this.std(`floor-${finish}`, () => {
    const real = REAL_FLOORS[finish];
    if (real) return this.photoLook(...real);
    if (finish === "terracotta") return { roughness: 0.55, map: drawn(1024, 1.2, (g, random) => tiles(g, random, 4, CLAY, shade(this.c.outside, 0.85), 7)) };
    if (finish === "concrete") return { roughness: 0.34, map: drawn(1024, 3, (g, random) => clouds(g, random, 1024, shade(this.c.outside, 0.78))) };
    const big = finish === "marble";
    return {
      // Polished stone shows the light of the windows. A kitchen tile shows less.
      roughness: big ? 0.07 : 0.3,
      map: drawn(1024, big ? 2.4 : 1.2, (g, random) => {
        const n = 2, s = 1024 / n;
        for (let i = 0; i < n * n; i++) {
          const x = (i % n) * s, y = Math.floor(i / n) * s;
          g.save();
          g.beginPath();
          g.rect(x, y, s, s);
          g.clip();
          g.translate(x, y);
          g.fillStyle = big ? shade(mix(this.c.daylight, this.c.wood, 0.1), 0.86 + random() * 0.05) : shade(this.c.wall, 0.88 + random() * 0.03);
          g.fillRect(0, 0, s, s);
          if (big) for (let k = 0; k < 90; k++) {
            // Soft clouds, as in cream marble.
            g.globalAlpha = 0.08 + random() * 0.14;
            g.filter = `blur(${8 + random() * 14}px)`;
            g.fillStyle = shade(random() < 0.5 ? mix(this.c.outside, this.c.wood, 0.3) : this.c.wall, 0.85 + random() * 0.25);
            g.beginPath();
            g.ellipse(random() * s, random() * s, 14 + random() * 60, 6 + random() * 22, random() * 3, 0, 7);
            g.fill();
          }
          g.filter = "none";
          g.globalAlpha = 1;
          veins(g, random, s, big ? shade(mix(this.c.outside, this.c.wood, 0.4), 0.8) : shade(this.c.outside, 0.85), big ? 9 : 6);
          g.restore();
        }
        g.strokeStyle = shade(this.c.outside, big ? 0.6 : 0.75);
        g.lineWidth = big ? 2.5 : 5;
        for (let i = 0; i <= n; i++) {
          g.strokeRect(i * s, -5, 0, 1034);
          g.strokeRect(-5, i * s, 1034, 0);
        }
      }),
    };
  });

  /** Calm shapes in the colours of the home, for a frame on the wall. */
  art = (n: number) => this.std(`art${n}`, () => ({
    roughness: 0.9,
    map: drawn(512, 1, (g, random) => {
      const { c } = this;
      g.fillStyle = c.daylight;
      g.fillRect(0, 0, 512, 512);
      const inks = [shade(c.wood, 0.9), shade(c.outside, 0.75), shade(c.custom, 0.85), shade(c.black, 1.6)];
      if (n % 3 === 0) {
        g.fillStyle = shade(c.wood, 1.2);
        g.beginPath(); g.arc(330, 170, 78, 0, 7); g.fill();
        for (let i = 0; i < 4; i++) {
          g.fillStyle = shade(inks[i % 3], 1.15 - i * 0.14);
          g.beginPath(); g.moveTo(0, 512);
          for (let x = 0; x <= 512; x += 32) g.lineTo(x, 250 + i * 62 + Math.sin(x / 90 + i * 2) * 36 + random() * 6);
          g.lineTo(512, 512); g.fill();
        }
      } else if (n % 3 === 1) {
        [[190, 380, 150], [330, 330, 110], [250, 160, 80]].forEach(([x, y, r], i) => {
          g.globalAlpha = 0.85; g.fillStyle = inks[i];
          g.beginPath(); g.arc(x, y, r, Math.PI, 0); g.lineTo(x + r, 512); g.lineTo(x - r, 512); g.fill();
        });
      } else {
        g.strokeStyle = inks[3]; g.fillStyle = inks[1]; g.lineWidth = 5;
        g.beginPath(); g.moveTo(256, 500); g.quadraticCurveTo(240, 260, 270, 70); g.stroke();
        for (let i = 0; i < 9; i++) for (const s of [-1, 1]) {
          g.globalAlpha = 0.8; g.beginPath();
          g.ellipse(256 + s * 62, 110 + i * 40, 66, 17, s * -0.5, 0, 7); g.fill();
        }
      }
      g.globalAlpha = 1;
    }),
  }));

  /** A soft dark area, where furniture stands on the floor. */
  contact = () => this.make("contact", () => new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    map: drawn(128, 1, (g) => {
      const pixels = g.createImageData(128, 128);
      for (let i = 0; i < 128 * 128; i++) {
        const fade = (v: number) => Math.min(1, Math.min(v, 127 - v) / 26);
        const a = fade(i % 128) * fade(Math.floor(i / 128));
        pixels.data[i * 4 + 3] = 105 * a * a * (3 - 2 * a);
      }
      g.putImageData(pixels, 0, 0);
    }),
  }));

  /** The models that this view asked for. */
  readonly models = new Set<string>();
  /** A copy of a model, with the size of the item. null until it has arrived. */
  model(name: ModelName, w: number, h: number, d: number): THREE.Object3D | null {
    this.models.add(name);
    if (!models.has(name)) {
      models.set(name, null);
      coming.add(name);
      const done = () => { coming.delete(name); tell(name); };
      new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(`${PATH}/models/${name}.glb`, ({ scene }) => {
        scene.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          o.geometry.userData.shared = true;
          // The file has small whole numbers. The photo view needs all shapes in the same kind of number.
          for (const [key, a] of Object.entries(o.geometry.attributes as Record<string, THREE.BufferAttribute>)) {
            if (a.array instanceof Float32Array && !("isInterleavedBufferAttribute" in a)) continue;
            const plain = new Float32Array(a.count * a.itemSize);
            for (let i = 0; i < plain.length; i++) plain[i] = a.getComponent(Math.floor(i / a.itemSize), i % a.itemSize);
            o.geometry.setAttribute(key, new THREE.BufferAttribute(plain, a.itemSize));
          }
        });
        models.set(name, scene);
        done();
      }, undefined, done);
    }
    const source = models.get(name);
    if (!source) return null;
    const copy = source.clone();
    const size = new THREE.Box3().setFromObject(copy);
    const s = size.getSize(new THREE.Vector3()), mid = size.getCenter(new THREE.Vector3());
    copy.position.set(-mid.x, -size.min.y, -mid.z);
    const group = new THREE.Group();
    group.add(copy);
    group.scale.set(w / s.x, h / s.y, d / s.z);
    copy.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    return group;
  }

  /** A lamp: its light parts, such as the shade, shine. */
  lampModel(name: ModelName, w: number, h: number, d: number) {
    const group = this.model(name, w, h, d);
    group?.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const source = o.material as THREE.MeshStandardMaterial;
      o.material = this.make(`lamp-${name}`, () => {
        const m = source.clone();
        Object.assign(m, { emissive: new THREE.Color(this.c.lamp), emissiveMap: source.map, emissiveIntensity: this.on ? 0.55 : 0 });
        m.userData.glow = 0.55;
        return m;
      });
    });
    return group;
  }

  dispose() {
    for (const m of this.all.values()) {
      if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshBasicMaterial) {
        // The photos stay for the next view.
        if (m.map instanceof THREE.CanvasTexture) m.map.dispose();
      }
      m.dispose();
    }
    this.all.clear();
  }
}

export type Grain = "x" | "y" | "z";

/** Texture position in metres for the six sides of a box. The grain follows one axis. */
function inMetres(geometry: THREE.BufferGeometry, grain: Grain) {
  const p = geometry.attributes.position, uv = geometry.attributes.uv, side = p.count / 6;
  for (let i = 0; i < p.count; i++) {
    const v = { x: p.getX(i), y: p.getY(i), z: p.getZ(i) };
    const axes: Grain[] = [["y", "z"], ["x", "z"], ["x", "y"]][Math.floor(i / side / 2)] as Grain[];
    const along = axes.includes(grain) ? grain : axes[1], across = axes[0] === along ? axes[1] : axes[0];
    uv.setXY(i, v[across], v[along]);
  }
  return geometry;
}

/** A board with slightly round edges, as real wood and stone have. */
export function board(w: number, h: number, d: number, grain: Grain = "y", r = 0.006) {
  return inMetres(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), grain);
}

/** A soft block. `puff` makes the top and the front bulge, as a filled cushion does. */
export function cushion(w: number, h: number, d: number, r = 0.06, puff = 0.02) {
  const g = new THREE.BoxGeometry(2, 2, 2, 12, 8, 12);
  const p = g.attributes.position, n = g.attributes.normal, size = [w / 2, h / 2, d / 2];
  const radius = Math.min(r, ...size);
  for (let i = 0; i < p.count; i++) {
    // More points near the edges, where the shape turns.
    const at = [p.getX(i), p.getY(i), p.getZ(i)].map((t, k) => Math.sin((t * Math.PI) / 2) * size[k]);
    const core = at.map((v, k) => Math.min(size[k] - radius, Math.max(radius - size[k], v)));
    const out = at.map((v, k) => v - core[k]);
    const long = Math.hypot(...out) || 1;
    const normal = out.map((v) => v / long);
    const bulge = at.map((v, k) => 1 - (v / size[k]) ** 2);
    const lift = [bulge[1] * bulge[2], bulge[0] * bulge[2], bulge[0] * bulge[1]];
    p.setXYZ(i, ...(core.map((v, k) => v + normal[k] * (radius + puff * Math.max(0, lift[k]))) as [number, number, number]));
    const tilt = normal.map((v, k) => v + (puff * 2 * at[k]) / size[k] ** 2);
    const l = Math.hypot(...tilt);
    n.setXYZ(i, ...(tilt.map((v) => v / l) as [number, number, number]));
  }
  return inMetres(g, "y");
}

/** A square cushion for a sofa: thick in the middle, with four pointed corners. */
export function pillow(s: number, thick: number) {
  const sheets = [1, -1].map((side) => {
    const g = new THREE.PlaneGeometry(2, 2, 18, 18), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = p.getY(i);
      const fold = Math.sin(u * 7 + v * 4) * 0.004 * (1 - u * u * v * v);
      p.setXYZ(i, (s / 2) * u * (1 - 0.11 * (1 - v * v)), (s / 2) * v * (1 - 0.11 * (1 - u * u)),
        side * ((thick / 2) * Math.pow((1 - u * u) * (1 - v * v), 0.42) + (Math.abs(u) < 1 && Math.abs(v) < 1 ? fold : 0)));
    }
    if (side < 0) for (let i = 0, k = g.index!; i < k.count; i += 3) {
      const a = k.getX(i);
      k.setX(i, k.getX(i + 1));
      k.setX(i + 1, a);
    }
    g.computeVertexNormals();
    return inMetres2(g);
  });
  return mergeGeometries(sheets);
}

/** Texture position in metres for a flat cloth. */
function inMetres2(g: THREE.BufferGeometry) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) g.attributes.uv.setXY(i, p.getX(i), p.getY(i));
  return g;
}

let plumes: THREE.BufferGeometry | null = null;
/** Dry pampas grass, about 0.45 m high, that stands in a vase. */
export function pampas() {
  if (plumes) return plumes;
  const random = sequence(11), points: number[] = [], normals: number[] = [];
  const hair = (a: THREE.Vector3, b: THREE.Vector3, wide: number) => {
    const across = new THREE.Vector3(random() - 0.5, 0, random() - 0.5).normalize().multiplyScalar(wide);
    for (const q of [a.clone().add(across), a.clone().sub(across), b]) {
      points.push(...q.toArray());
      normals.push(...q.clone().sub(a).add(new THREE.Vector3(random() - 0.5, 0.4, random() - 0.5)).normalize().toArray());
    }
  };
  for (let k = 0; k < 7; k++) {
    const turn = k * 2.4, lean = 0.05 + random() * 0.13, high = 0.3 + random() * 0.15;
    const stem = (t: number) => new THREE.Vector3(Math.cos(turn) * lean * t * t, high * t * (1 - 0.12 * t * t), Math.sin(turn) * lean * t * t);
    for (let i = 0; i < 8; i++) hair(stem(i / 8), stem((i + 1.4) / 8), 0.0025);
    for (let i = 0; i < 700; i++) {
      const t = 0.42 + random() * 0.58, from = stem(t), round = random() * 7, r = 0.034 * Math.sin(Math.min(1, (t - 0.38) * 1.9) * Math.PI * 0.9) + 0.006;
      hair(from, from.clone().add(new THREE.Vector3(Math.cos(round) * r + Math.cos(turn) * 0.012, 0.014 + random() * 0.03, Math.sin(round) * r + Math.sin(turn) * 0.012)), 0.0022);
    }
  }
  plumes = new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    .setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3))
    .setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((points.length / 3) * 2), 2));
  plumes.userData.shared = true;
  return plumes;
}

export function add(
  parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material,
  x = 0, y = 0, z = 0, turn: [number, number, number] = [0, 0, 0],
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.set(...turn);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

const unit = new THREE.BoxGeometry(1, 1, 1);
unit.userData.shared = true;
/** Half of a round bar, one metre in each direction. Its flat side is at the back. */
export const flute = new THREE.CylinderGeometry(0.5, 0.5, 1, 14, 1, true, -Math.PI / 2, Math.PI);
flute.scale(1, 1, 2).translate(0, 0, -0.5);
flute.userData.shared = true;

/** One square of a carved screen: a hole with eight points. One metre wide. */
export const screen = (() => {
  const square = new THREE.Shape([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, y]) => new THREE.Vector2(x, y)));
  square.holes.push(new THREE.Path(Array.from({ length: 16 }, (_, i) => {
    const a = (-i * Math.PI) / 8, r = i % 2 ? 0.33 : 0.46;
    return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r);
  })));
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    square.holes.push(new THREE.Path([[0.46, 0.33], [0.33, 0.46], [0.46, 0.46]].map(([p, q]) => new THREE.Vector2(x * p, y * q))));
  }
  return new THREE.ExtrudeGeometry(square, { depth: 1, bevelEnabled: false });
})();
screen.userData.shared = true;

/** Many equal shapes in one draw, boxes if no other shape is given: the slats of a wall or a door. Each one is [x, y, z, w, h, d]. */
export function strips(parent: THREE.Object3D, list: number[][], material: THREE.Material, shape: THREE.BufferGeometry = unit) {
  if (!list.length) return;
  const mesh = new THREE.InstancedMesh(shape, material, list.length);
  const m = new THREE.Matrix4();
  list.forEach(([x, y, z, w, h, d], i) => mesh.setMatrixAt(i, m.makeScale(w, h, d).setPosition(x, y, z)));
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
}

/** Free the memory of a group. The shapes that all items share stay. */
export function clear(group: THREE.Object3D) {
  group.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose();
    if ((o instanceof THREE.Mesh || o instanceof THREE.Line) && !o.geometry.userData.shared) o.geometry.dispose();
  });
  group.clear();
}
