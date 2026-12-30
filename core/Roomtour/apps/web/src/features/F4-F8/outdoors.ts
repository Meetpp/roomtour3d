import * as THREE from "three";
import { drawn, sequence, type Kit } from "./kit.ts";
import { mix, OPEN_AIR, shade } from "./materials.ts";

// The surfaces and the sky of the street, and a builder for many boxes with a texture.

type Look = THREE.Material;
type Part = { p: number[]; n: number[]; t: number[]; i: number[] };

/** The six sides of a box: the direction, and the two directions along the side. */
const FACES = [0, 1, 2].flatMap((axis) => [1, -1].map((sign) => ({ axis, sign, u: axis === 0 ? 2 : 0, v: axis === 1 ? 2 : 1 })));

/** Boxes that become one drawing for each material. A texture has its real size in metres on all of them. */
export class Boxes {
  private parts = new Map<Look, Part>();

  /** `fit` puts one full picture on each side, for the glass of a window. */
  add(look: Look, x: number, y: number, z: number, w: number, h: number, d: number, fit = false) {
    if (w < 0.001 || h < 0.001 || d < 0.001) return;
    let part = this.parts.get(look);
    if (!part) this.parts.set(look, (part = { p: [], n: [], t: [], i: [] }));
    const at = [x, y, z], half = [w / 2, h / 2, d / 2];
    for (const { axis, sign, u, v } of FACES) {
      const first = part.p.length / 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const point = [...at], normal = [0, 0, 0];
        point[axis] += sign * half[axis];
        point[u] += a * half[u];
        point[v] += b * half[v];
        normal[axis] = sign;
        part.p.push(...point);
        part.n.push(...normal);
        if (fit) part.t.push((a + 1) / 2, (b + 1) / 2);
        else part.t.push(point[u], point[v]);
      }
      // The points must turn to the left when a person looks at the side.
      const turn = (axis === 2) === (sign > 0);
      part.i.push(...(turn ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((k) => first + k));
    }
  }

  /** One flat side of any direction. The points go around it, and `normal` is the side that a person sees. */
  sheet(look: Look, points: [number, number, number][], normal: [number, number, number], uv: [number, number][], index: number[]) {
    let part = this.parts.get(look);
    if (!part) this.parts.set(look, (part = { p: [], n: [], t: [], i: [] }));
    const first = part.p.length / 3, [a, b, c] = index.slice(0, 3).map((k) => new THREE.Vector3(...points[k]));
    const turned = b.sub(a).cross(c.sub(a)).dot(new THREE.Vector3(...normal)) < 0;
    points.forEach((point, k) => { part.p.push(...point); part.n.push(...normal); part.t.push(...uv[k]); });
    for (let k = 0; k < index.length; k += 3) part.i.push(first + index[k], first + index[k + (turned ? 2 : 1)], first + index[k + (turned ? 1 : 2)]);
  }

  /** `heights` puts a copy at each of these heights, in the same drawing. */
  build(heights?: number[]) {
    const group = new THREE.Group();
    for (const [look, { p, n, t, i }] of this.parts) {
      const shape = new THREE.BufferGeometry()
        .setAttribute("position", new THREE.Float32BufferAttribute(p, 3))
        .setAttribute("normal", new THREE.Float32BufferAttribute(n, 3))
        .setAttribute("uv", new THREE.Float32BufferAttribute(t, 2))
        .setIndex(i);
      const mesh = heights ? new THREE.InstancedMesh(shape, look, heights.length) : new THREE.Mesh(shape, look);
      if (mesh instanceof THREE.InstancedMesh) heights!.forEach((up, k) => mesh.setMatrixAt(k, new THREE.Matrix4().makeTranslation(0, up, 0)));
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}

const standard = (kit: Kit, key: string, look: () => THREE.MeshStandardMaterialParameters) => kit.make(key, () => new THREE.MeshStandardMaterial(look()));

export const grass = (kit: Kit) => standard(kit, "grass", () => ({
  roughness: 1, vertexColors: true,
  map: drawn(1024, 5, (g, random) => {
    g.fillStyle = OPEN_AIR.grass[0];
    g.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 52000; i++) {
      const x = random() * 1024, y = random() * 1024, long = 5 + random() * 13, turn = random() * 7;
      g.globalAlpha = 0.25 + random() * 0.5;
      g.strokeStyle = shade(OPEN_AIR.grass[i % 3], 0.65 + random() * 0.7);
      g.lineWidth = 0.8 + random() * 1.4;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(turn) * long, y + Math.sin(turn) * long); g.stroke();
    }
    g.globalAlpha = 1;
  }),
}));

const speckle = (g: CanvasRenderingContext2D, random: () => number, hex: string, count: number, most: number) => {
  g.fillStyle = hex;
  g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < count; i++) {
    g.globalAlpha = 0.15 + random() * 0.45;
    g.fillStyle = shade(hex, random() < 0.5 ? 0.6 : 1.45);
    const s = 0.8 + random() * most;
    g.fillRect(random() * 1024, random() * 1024, s, s);
  }
  g.globalAlpha = 1;
};

export const asphalt = (kit: Kit) => standard(kit, "asphalt", () => ({
  roughness: 0.95,
  map: drawn(1024, 4, (g, random) => {
    speckle(g, random, OPEN_AIR.asphalt, 42000, 3);
    // Old repairs and thin cracks.
    g.strokeStyle = shade(OPEN_AIR.asphalt, 0.5);
    for (let i = 0; i < 5; i++) {
      let x = random() * 1024, y = random() * 1024;
      g.globalAlpha = 0.5;
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 14; k++) g.lineTo((x += (random() - 0.5) * 60), (y += random() * 34));
      g.stroke();
    }
    g.globalAlpha = 1;
  }),
}));

export const paving = (kit: Kit) => standard(kit, "paving", () => ({
  roughness: 0.9,
  map: drawn(1024, 1.6, (g, random) => {
    speckle(g, random, OPEN_AIR.paving, 9000, 3);
    for (let row = 0; row < 8; row++) for (let k = -1; k < 4; k++) {
      const x = k * 256 + (row % 2) * 128, y = row * 128;
      g.globalAlpha = 0.22;
      // The first and the last stone of a row are the same one.
      g.fillStyle = shade(OPEN_AIR.paving, 0.7 + (((k + 4) % 4) * 37 + row * 53) % 100 / 160);
      g.fillRect(x, y, 256, 128);
      g.globalAlpha = 0.75;
      g.strokeStyle = shade(OPEN_AIR.paving, 0.5);
      g.lineWidth = 5;
      g.strokeRect(x, y, 256, 128);
    }
    g.globalAlpha = 1;
  }),
}));

export const bark = (kit: Kit) => standard(kit, "bark", () => ({
  roughness: 1,
  map: drawn(256, 1, (g, random) => {
    g.fillStyle = OPEN_AIR.bark;
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 700; i++) {
      g.globalAlpha = 0.4;
      g.fillStyle = shade(OPEN_AIR.bark, random() < 0.5 ? 0.55 : 1.4);
      g.fillRect(random() * 256, random() * 256, 1 + random() * 3, 12 + random() * 50);
    }
    g.globalAlpha = 1;
  }),
}));

/** A twig with leaves on a clear sheet. A crown is made of many of them. */
export const leaves = (kit: Kit) => kit.make("leaves", () => {
  const map = drawn(512, 1, (g, random) => {
    for (let i = 0; i < 150; i++) {
      const turn = random() * 7, away = Math.sqrt(random()) * 205, long = 20 + random() * 20;
      g.save();
      g.translate(256 + Math.cos(turn) * away, 256 + Math.sin(turn) * away);
      g.rotate(turn + (random() - 0.5) * 2);
      g.fillStyle = shade(OPEN_AIR.leaf[i % 3], 0.65 + (i / 150) * 0.65);
      g.beginPath(); g.moveTo(-long, 0); g.quadraticCurveTo(0, -long * 0.62, long, 0); g.quadraticCurveTo(0, long * 0.62, -long, 0); g.fill();
      g.strokeStyle = shade(OPEN_AIR.leaf[i % 3], 1.25);
      g.globalAlpha = 0.35;
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(-long, 0); g.lineTo(long, 0); g.stroke();
      g.restore();
    }
  });
  const look = new THREE.MeshStandardMaterial({ map, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.85, vertexColors: true });
  // Both sides of a leaf get the light of the full crown. Else half of the leaves are black.
  look.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>",
      THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0"));
  };
  return look;
});

/** The kinds of window: with curtains, with a blind, and dark. */
export const WINDOWS = 4;
/** Glass from the street: the room behind it is dark, and the sky shows in it. */
export const windowGlass = (kit: Kit, kind: number) => kit.make(`street-window${kind}`, () => {
  const map = drawn(256, 1, (g, random) => {
    const room = g.createLinearGradient(0, 0, 0, 256);
    room.addColorStop(0, shade(OPEN_AIR.room, 0.7));
    room.addColorStop(1, shade(OPEN_AIR.room, 1.5));
    g.fillStyle = room;
    g.fillRect(0, 0, 256, 256);
    const cloth = [OPEN_AIR.curtain, shade(OPEN_AIR.curtain, 0.78), OPEN_AIR.blind, OPEN_AIR.curtain][kind];
    if (kind === 2) for (let y = 0; y < 130; y += 9) {
      g.fillStyle = shade(cloth, 0.8 + random() * 0.15);
      g.fillRect(0, y, 256, 7);
    }
    else if (kind !== 3) for (const side of [0, 1]) for (let i = 0; i < 9; i++) {
      // The folds of the cloth.
      g.fillStyle = shade(cloth, i % 2 ? 0.62 : 0.85);
      g.fillRect(side ? 256 - (i + 1) * 8 : i * 8, 0, 8, 256);
    }
  }, 7 + kind);
  const look = new THREE.MeshPhysicalMaterial({ map, roughness: 0.04, ior: 2.3, envMapIntensity: 1.5, emissive: kit.c.lamp, emissiveMap: map, emissiveIntensity: 0 });
  // Not everybody is at home in the evening.
  look.userData.evening = kind === 3 ? 0 : [1.5, 0.9, 0.5][kind];
  return look;
});

export const streetLamp = (kit: Kit) => kit.make("street-lamp", () => {
  const look = new THREE.MeshStandardMaterial({ color: kit.c.white, emissive: kit.c.lamp, emissiveIntensity: 0 });
  look.userData.evening = 5;
  return look;
});

export const carPaint = (kit: Kit, hex: string) => kit.make(`car${hex}`, () => new THREE.MeshPhysicalMaterial({ color: hex, metalness: 0.35, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 }));

/** Rain makes the ground dark, and the road shines. In the evening the windows and the lamps are on. */
export function setOutdoors(kit: Kit, wet: boolean, evening: number) {
  for (const [look, dry, rainy] of [[asphalt(kit), 0.95, 0.22], [paving(kit), 0.9, 0.3], [grass(kit), 1, 0.8]] as const) {
    look.color.setScalar(wet ? 0.55 : 1);
    look.roughness = wet ? rainy : dry;
  }
  for (const look of [streetLamp(kit), ...Array.from({ length: WINDOWS }, (_, i) => windowGlass(kit, i))]) look.emissiveIntensity = look.userData.evening * evening;
}

const SKY_W = 2048, SKY_H = 512;
let cover: Float32Array | null = null;
/** How much cloud each direction of the sky has, from 0 to about 1. A cloud near the horizon is far away, so it is flat. */
function cloudCover() {
  if (cover) return cover;
  const random = sequence(31), grid = Float32Array.from({ length: 65536 }, () => random());
  const at = (x: number, y: number) => grid[((y & 255) << 8) | (x & 255)];
  const noise = (x: number, y: number) => {
    const i = Math.floor(x), k = Math.floor(y), u = x - i, v = y - k, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
    return (at(i, k) * (1 - a) + at(i + 1, k) * a) * (1 - b) + (at(i, k + 1) * (1 - a) + at(i + 1, k + 1) * a) * b;
  };
  cover = new Float32Array(SKY_W * SKY_H);
  for (let y = 0; y < SKY_H; y++) {
    const up = ((SKY_H - y - 0.5) / SKY_H) * (Math.PI / 2), far = 2.6 / (Math.sin(up) + 0.09);
    for (let x = 0; x < SKY_W; x++) {
      const turn = (x / SKY_W) * Math.PI * 2, r = Math.cos(up) * far;
      let px = Math.cos(turn) * r + 90, py = Math.sin(turn) * r + 90, sum = 0, part = 0.5;
      for (let k = 0; k < 6; k++, part /= 2, px *= 2.03, py *= 2.03) sum += noise(px, py) * part;
      cover[y * SKY_W + x] = sum;
    }
  }
  return cover;
}

const skies = new Map<string, THREE.CanvasTexture>();
export type OpenSky = keyof typeof OPEN_AIR.skies;
/** All directions of the open sky by day. The sun is in the direction of +x, at this height in degrees. */
export function openSky(kind: OpenSky, altitude: number) {
  altitude = Math.round(altitude / 2) * 2;
  const key = `${kind}${kind === "sunny" ? altitude : ""}`, made = skies.get(key);
  if (made) return made;
  const c = OPEN_AIR.skies[kind], rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const high = rgb(c.high), low = rgb(hazeOf(kind, altitude)), light = rgb(mix(c.light, OPEN_AIR.evening, kind === "sunny" ? lowSun(altitude) * 0.6 : 0)), dark = rgb(c.dark);
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d")!;
  canvas.width = SKY_W;
  canvas.height = SKY_H * 2;
  const picture = g.createImageData(SKY_W, SKY_H), clouds = cloudCover();
  const step = (from: number, to: number, v: number) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < SKY_H; y++) {
    const up = 1 - y / SKY_H, air = Math.exp(-up * 5.5), seen = step(0.015, 0.14, up);
    for (let x = 0; x < SKY_W; x++) {
      const n = clouds[y * SKY_W + x], part = step(c.from, c.to, n) * seen, thick = step(c.from + 0.05, c.to + 0.16, n);
      for (let k = 0; k < 3; k++) {
        const clear = high[k] + (low[k] - high[k]) * air;
        picture.data[(y * SKY_W + x) * 4 + k] = clear + (light[k] + (dark[k] - light[k]) * thick - clear) * part;
      }
      picture.data[(y * SKY_W + x) * 4 + 3] = 255;
    }
  }
  g.putImageData(picture, 0, 0);
  // Under the horizon: the haze, and then the light that comes back from the land.
  const land = g.createLinearGradient(0, SKY_H, 0, SKY_H * 1.35);
  land.addColorStop(0, hazeOf(kind, altitude));
  land.addColorStop(0.25, hazeOf(kind, altitude));
  land.addColorStop(1, c.land);
  g.fillStyle = land;
  g.fillRect(0, SKY_H, SKY_W, SKY_H);
  if (kind === "sunny") {
    const x = SKY_W / 2, y = SKY_H - (altitude / 90) * SKY_H, r = 190, glow = g.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, OPEN_AIR.sun);
    glow.addColorStop(0.035, OPEN_AIR.sun);
    glow.addColorStop(0.06, `${OPEN_AIR.sun}99`);
    glow.addColorStop(0.3, `${OPEN_AIR.sun}33`);
    glow.addColorStop(1, `${OPEN_AIR.sun}00`);
    g.fillStyle = glow;
    g.fillRect(x - r, y - r, r * 2, Math.min(r * 2, SKY_H - y + r));
  }
  const map = new THREE.CanvasTexture(canvas);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.colorSpace = THREE.SRGBColorSpace;
  skies.set(key, map);
  return map;
}

/** 1 when the sun is at the horizon, 0 from 14 degrees. */
const lowSun = (altitude: number) => Math.min(1, Math.max(0, 1 - altitude / 14));
/** The colour of the air far away. The far land has the same one, so the horizon has no hard line. */
export const hazeOf = (kind: OpenSky, altitude: number) => kind === "sunny" ? mix(OPEN_AIR.skies.sunny.low, OPEN_AIR.evening, lowSun(altitude) * 0.8) : OPEN_AIR.skies[kind].low;
