import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace } from "three";

/** The same "random" number for the same input, so the house never changes between visits. */
export function hash(x: number, y = 0): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

/** Smooth noise that repeats after `period` cells, so a tile has no seam. */
function noise(x: number, y: number, periodX: number, periodY = periodX): number {
  const [xi, yi] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - xi, y - yi];
  const [u, v] = [fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)];
  const at = (i: number, j: number) => hash(((xi + i) % periodX) + 17, ((yi + j) % periodY) + 53);
  return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
}

const layered = (u: number, v: number, cells: number) =>
  noise(u * cells, v * cells, cells) * 0.55 + noise(u * cells * 2, v * cells * 2, cells * 2) * 0.3 + noise(u * cells * 4, v * cells * 4, cells * 4) * 0.15;

/**
 * Paints brightness only. The material multiplies it with a brand colour,
 * so the texture holds no colour of its own.
 */
function paint(size: number, metres: number, light: (u: number, v: number) => number, alpha?: (u: number, v: number) => number) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [u, v] = [x / size, y / size];
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.max(0, Math.min(1, light(u, v))) * 255;
      data[i + 3] = alpha ? alpha(u, v) * 255 : 255;
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(1 / metres, 1 / metres);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Boards that run up a wall, or along a floor. */
const boards = (count: number, gap: number) => (u: number, v: number) => {
  const board = Math.floor(u * count);
  const inside = u * count - board;
  if (inside < gap || inside > 1 - gap) return 0.28;
  const grain = noise(u * 96, v * 5 + hash(board) * 5, 96, 5);
  return 0.66 + hash(board, 3) * 0.2 + grain * 0.16;
};

/** Cut stone in rows, each row moved by a part of a block. */
const blocks = (rows: number, cols: number, joint: number) => (u: number, v: number) => {
  const row = Math.floor(v * rows);
  const shifted = u * cols + (row % 2) * 0.5;
  const col = Math.floor(shifted) % cols;
  const [bx, by] = [shifted - Math.floor(shifted), v * rows - row];
  if (by < joint * rows || bx < joint * cols) return 0.5;
  return 0.68 + hash(row + 5, col + 9) * 0.16 + layered(u, v, 16) * 0.2;
};

export function makeTextures() {
  const leaves = Array.from({ length: 34 }, (_, i) => ({
    x: 0.14 + hash(i, 1) * 0.72,
    y: 0.14 + hash(i, 2) * 0.72,
    angle: hash(i, 3) * Math.PI,
    tone: 0.6 + hash(i, 4) * 0.4,
  }));
  const leafAt = (u: number, v: number) =>
    leaves.findLast(({ x, y, angle }) => {
      const [dx, dy] = [u - x, v - y];
      const along = dx * Math.cos(angle) + dy * Math.sin(angle);
      const across = -dx * Math.sin(angle) + dy * Math.cos(angle);
      return (along / 0.105) ** 2 + (across / 0.045) ** 2 < 1;
    });

  return {
    wood: paint(512, 1.2, boards(10, 0.05)),
    oak: paint(512, 1.6, boards(8, 0.015)),
    stone: paint(512, 2.4, blocks(8, 3, 0.004)),
    paving: paint(512, 1.8, blocks(2, 2, 0.006)),
    plaster: paint(256, 3, (u, v) => 0.94 + layered(u, v, 16) * 0.06),
    slab: paint(256, 4, (u, v) => 0.9 + layered(u, v, 16) * 0.1),
    rough: paint(256, 1.5, (u, v) => 0.6 + layered(u, v, 32) * 0.4),
    cloth: paint(256, 0.4, (u, v) => 0.86 + noise(u * 64, v * 64, 64) * 0.1 + (Math.floor(u * 64) + Math.floor(v * 64)) % 2 * 0.04),
    lawn: paint(512, 9, (u, v) => 0.4 + layered(u, v, 16) * 0.6),
    leaf: paint(128, 1, (u, v) => leafAt(u, v)?.tone ?? 0.7, (u, v) => (leafAt(u, v) ? 1 : 0)),
  };
}
