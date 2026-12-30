import * as THREE from "three";
import { add, board, cushion, flute, screen, strips, type Kit, type Photo } from "./kit.ts";
import { boundary, SIDES, type Room, type Side } from "./home.ts";
import { hasCurtains, LOOKS, wallLook, type RoomLook, type Wall, type WallArt, type WallDesign } from "./looks.ts";
import { ART_MODELS } from "./models.ts";
import { brightness, CLAY, mix, shade } from "./materials.ts";

// What a designer puts on the walls and the ceiling of a room.
// A wall starts at x = 0, y goes up, and z = 0 is its surface. The room is at +z.

/** A door or a window in the wall. */
export type Hole = { from: number; to: number; bottom: number; top: number };

/** The parts of the wall between the openings, from the floor to the ceiling. */
export function clearParts(length: number, holes: Hole[]): [number, number][] {
  const parts: [number, number][] = [];
  let x = 0;
  for (const h of [...holes].sort((a, b) => a.from - b.from)) {
    if (h.from - x > 0.02) parts.push([x, h.from]);
    x = Math.max(x, h.to);
  }
  if (length - x > 0.02) parts.push([x, length]);
  return parts;
}

/** The free heights of a narrow strip of wall: above and below the openings. */
export function freeHeights(x0: number, x1: number, high: number, holes: Hole[]): [number, number][] {
  const h = holes.find((o) => o.from < x1 - 0.001 && o.to > x0 + 0.001);
  if (!h) return [[0, high]];
  return ([[0, h.bottom], [h.top, high]] as [number, number][]).filter(([a, b]) => b - a > 0.03);
}

const widest = (parts: [number, number][]) => parts.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a), [0, 0] as [number, number]);

/** The walls with a real photo: how rough they are, and the width of one sheet or slab. */
const REAL_WALLS: Partial<Record<WallDesign, { photo: Photo; roughness: number; slab?: number; painted?: boolean }>> = {
  plaster: { photo: "plaster", roughness: 0.95, painted: true }, grassPaper: { photo: "grassPaper", roughness: 0.9 }, rattan: { photo: "rattan", roughness: 0.85 },
  leather: { photo: "leather", roughness: 0.5, slab: 0.9 }, travertine: { photo: "travertine", roughness: 0.3, slab: 1.2 },
  blackMarble: { photo: "blackMarble", roughness: 0.1, slab: 1.2 }, greenOnyx: { photo: "greenOnyx", roughness: 0.12, slab: 1.2 },
  blueTiles: { photo: "blueTiles", roughness: 0.2 }, oldBrick: { photo: "oldBrick", roughness: 0.95 }, whiteBrick: { photo: "whiteBrick", roughness: 0.7 }, stoneWall: { photo: "stoneWall", roughness: 0.95 },
};

export function buildWall(
  kit: Kit, design: WallDesign, art: WallArt, length: number, high: number, holes: Hole[], paint: string, curtains = false,
): THREE.Group {
  const g = new THREE.Group();
  const parts = clearParts(length, holes);
  // Curtains cover a part of the wall beside a window, so the loops and the lamps stay out of it.
  const seen = (x0: number, x1: number): [number, number] => {
    if (!curtains) return [x0, x1];
    const window = holes.filter((h) => h.bottom > 0);
    return [x0 + (window.some((h) => Math.abs(h.to - x0) < 0.02) ? 0.3 : 0), x1 - (window.some((h) => Math.abs(h.from - x1) < 0.02) ? 0.3 : 0)];
  };
  const [a, b] = widest(parts), room = b - a;

  /** Boards side by side, cut around the openings. */
  const boards = (x0: number, x1: number, width: number, thick: number, gap: number, make: (i: number) => THREE.Material, from = 0, to = high) => {
    const n = Math.max(1, Math.round((x1 - x0) / width)), step = (x1 - x0) / n;
    const cuts = [...new Set([...Array.from({ length: n + 1 }, (_, i) => x0 + i * step), ...holes.flatMap((h) => [h.from, h.to]).filter((x) => x > x0 && x < x1)])].sort((p, q) => p - q);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const w = cuts[i + 1] - cuts[i];
      if (w < 0.03) continue;
      for (const [y0, y1] of freeHeights(cuts[i], cuts[i + 1], high, holes)) {
        const low = Math.max(y0, from), top = Math.min(y1, to);
        if (top - low > 0.05) {
          const mesh = add(g, board(w - gap, top - low, thick, "y", 0.003), make(i), cuts[i] + w / 2, (low + top) / 2, thick / 2);
          // Each board shows another part of the wood.
          mesh.geometry.attributes.uv.needsUpdate = true;
          const uv = mesh.geometry.attributes.uv;
          for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) + i * 0.37, uv.getY(k) + i * 0.61);
        }
      }
    }
  };
  const slats = (x0: number, x1: number, kind: "oak" | "walnut") => {
    boards(x0, x1, 1.2, 0.006, 0, () => kit.paint(shade(kit.c.woodDark, 0.55)));
    const n = Math.max(1, Math.round((x1 - x0) / 0.036)), step = (x1 - x0) / n;
    strips(g, Array.from({ length: n }, (_, i) => x0 + step * (i + 0.5)).flatMap((x) =>
      freeHeights(x - step / 2, x + step / 2, high, holes).map(([y0, y1]) => [x, (y0 + y1) / 2, 0.013, step * 0.84, y1 - y0, 0.016])), kit.wood(kind));
  };
  /** Tall loops in relief, up from the floor and down from the ceiling, with two brass lamps. */
  const arches = (x0: number, x1: number) => {
    const base = kit.paint(shade(mix(paint, kit.c.wood, 0.16), 0.78), 0.75), line = base;
    boards(x0, x1, x1 - x0, 0.014, 0, () => base);
    [x0, x1] = seen(x0, x1);
    if (x1 - x0 < 0.3) return;
    const n = Math.max(1, Math.round((x1 - x0) / 0.46)), step = (x1 - x0) / n, r = Math.min(0.18, step * 0.38);
    for (let i = 0; i < n; i++) {
      const x = x0 + step * (i + 0.5), up = i % 2 === 1, end = up ? high * 0.68 + (i % 4 === 3 ? 0.18 : 0) : high * 0.33;
      const ring = (radius: number) => {
        const s = new THREE.Path();
        if (up) { s.moveTo(x - radius, 0.09); s.lineTo(x - radius, end); s.absarc(x, end, radius, Math.PI, 0, true); s.lineTo(x + radius, 0.09); }
        else { s.moveTo(x + radius, high - 0.01); s.lineTo(x + radius, end); s.absarc(x, end, radius, 0, Math.PI, true); s.lineTo(x - radius, high - 0.01); }
        s.closePath();
        return s;
      };
      const shape = new THREE.Shape(ring(r).getPoints(28));
      shape.holes.push(ring(r - 0.012));
      add(g, new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1, curveSegments: 28 }), line, 0, 0, 0.014);
      if (i) add(g, board(0.012, high, 0.01), line, x0 + step * i, high / 2, 0.019);
      if (up || n < 3) lamp(x, up ? end : high * 0.62);
    }
    add(g, board(0.15, 0.075, 0.012), kit.black(), x1 - step / 2, 1.18, 0.021);
    if (n >= 3 && n % 2 === 1) lamp(x0 + step * (n - 0.5), high * 0.45);
  };
  const lamp = (x: number, y: number) => {
    // A hammered gold plate: many small flat places catch the light.
    const plate = new THREE.CylinderGeometry(0.102, 0.108, 0.014, 56, 1), face = new THREE.RingGeometry(0.03, 0.102, 56, 9), p = face.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.012 * (Math.hypot(p.getX(i), p.getY(i)) / 0.1) ** 2 + Math.sin(i * 12.9898) * 0.0016);
    face.computeVertexNormals();
    add(g, plate, kit.brass(), x, y, 0.034, [Math.PI / 2, 0, 0]);
    add(g, face, kit.brass(), x, y, 0.042);
    add(g, new THREE.SphereGeometry(0.03, 24, 16), kit.glow(3), x, y, 0.05);
    const spot = new THREE.Object3D();
    spot.position.set(x, y, 0.2);
    spot.userData.lamp = 1;
    g.add(spot);
  };
  const frame = (x0: number, x1: number, y0: number, y1: number, material: THREE.Material) => {
    const t = 0.028, w = x1 - x0, h = y1 - y0;
    for (const y of [y0, y1]) add(g, board(w + t, t, 0.022, "x", 0.008), material, (x0 + x1) / 2, y, 0.011);
    for (const x of [x0, x1]) add(g, board(t, h, 0.022, "y", 0.008), material, x, (y0 + y1) / 2, 0.011);
  };

  /** One sheet over the wall, so its drawing goes on around the openings. */
  const sheet = (material: THREE.Material, joint: number) => {
    boards(0, length, joint, 0.012, joint < length ? 0.006 : 0, () => material);
    for (const mesh of g.children) if (mesh instanceof THREE.Mesh && mesh.material === material) {
      const p = mesh.geometry.attributes.position, uv = mesh.geometry.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) + mesh.position.x, p.getY(i) + mesh.position.y);
    }
  };

  const real = REAL_WALLS[design];
  if (real) sheet(kit.surface(real.photo, real.roughness, real.painted ? paint : undefined), real.slab ?? length);
  switch (design) {
    case "brick": {
      boards(0, length, length, 0.008, 0, () => kit.paint(shade(kit.c.outside, 0.86), 1));
      const row = 0.075, long = 0.23, bricks: number[][][] = CLAY.map(() => []);
      for (let k = 0; k * row < high - 0.02; k++) {
        const y = k * row, cut = clearParts(length, holes.filter((h) => h.bottom < y + row && h.top > y));
        for (const [x0, x1] of cut) for (let i = Math.floor(x0 / long) - 1; i * long < x1; i++) {
          const l = Math.max(x0, (i + (k % 2) / 2) * long + 0.005), r = Math.min(x1, (i + 1 + (k % 2) / 2) * long - 0.005), top = Math.min(high, y + row - 0.01);
          if (r - l > 0.02) bricks[(i * 7 + k * 5 + ((i * k) % 3) + 70) % 3].push([(l + r) / 2, (y + top) / 2, 0.011, r - l, top - y, 0.014 + ((i * 5 + k * 3 + 50) % 4) * 0.0015]);
        }
      }
      bricks.forEach((list, i) => strips(g, list, kit.paint(CLAY[i], 0.95)));
      break;
    }
    case "concrete": sheet(kit.concrete(), 1.2); break;
    case "wallpaper": sheet(kit.wallpaper(paint), length); break;
    case "fluted": {
      const n = Math.max(1, Math.round(length / 0.06)), step = length / n;
      strips(g, Array.from({ length: n }, (_, i) => step * (i + 0.5)).flatMap((x) => freeHeights(x - step / 2, x + step / 2, high, holes)
        .map(([y0, y1]) => [x, (y0 + y1) / 2, 0.001, step, y1 - y0, step * 0.42])), kit.paint(shade(paint, 0.9), 0.7), flute);
      break;
    }
    case "lattice": {
      const wood = kit.wood("walnut"), behind = kit.paint(shade(paint, 0.96)), low = 0.9, top = high - 0.12;
      for (const [x0, x1] of parts) {
        const wide = x1 - x0;
        if (wide < 0.3) continue;
        const mid = (x0 + x1) / 2, n = Math.max(1, Math.round(wide / 0.95)), each = wide / n;
        add(g, board(wide, low, 0.02), wood, mid, low / 2, 0.01);
        add(g, board(wide, high - low, 0.006), behind, mid, (low + high) / 2, 0.003);
        for (const y of [low, top]) add(g, board(wide, 0.05, 0.05, "x"), wood, mid, y, 0.025);
        for (let i = 0; i <= n; i++) add(g, board(0.045, top - low, 0.046), wood, Math.min(x1 - 0.0225, Math.max(x0 + 0.0225, x0 + each * i)), (low + top) / 2, 0.024);
        const nx = Math.max(1, Math.round(wide / 0.16)), ny = Math.max(1, Math.round((top - low) / 0.16)), w = wide / nx, h = (top - low) / ny;
        strips(g, Array.from({ length: nx * ny }, (_, i) => [x0 + w * ((i % nx) + 0.5), low + h * (Math.floor(i / nx) + 0.5), 0.018, w, h, 0.014]), wood, screen);
        // A hidden strip of light behind the screen.
        add(g, board(wide - 0.06, 0.012, 0.01), kit.glow(1.6), mid, top - 0.035, 0.011);
      }
      break;
    }
    case "feature":
      if (room >= 2.4) {
        slats(a, a + room * 0.36, "oak");
        arches(a + room * 0.36, a + room * 0.74);
        add(g, board(0.03, high, 0.034), kit.wood(), a + room * 0.74 + 0.015, high / 2, 0.017);
      } else {
        // With a window in the middle, one side has the loops and the other side has the wood.
        arches(a, b);
        for (const [x0, x1] of parts) if (x0 !== a) slats(x0, x1, "oak");
      }
      break;
    case "slats": slats(0, length, "oak"); break;
    case "slatsDark": slats(0, length, "walnut"); break;
    case "arches": for (const [x0, x1] of parts) if (x1 - x0 > 0.35) arches(x0, x1); break;
    case "panels": boards(0, length, 0.62, 0.018, 0.008, () => kit.wood()); break;
    case "stone": {
      // Dark paint around it calls for dark stone.
      const stone = kit.marble(brightness(paint) < 0.75);
      boards(0, length, 1.1, 0.014, 0, () => stone);
      for (const [x0, x1] of parts) {
        const n = Math.round((x1 - x0) / 1.1);
        for (let i = 1; i < n; i++) add(g, board(0.012, high, 0.02), kit.brass(), x0 + ((x1 - x0) / n) * i, high / 2, 0.01);
      }
      break;
    }
    case "classic": {
      const line = kit.paint(shade(paint, 1.05), 0.6);
      for (const [x0, x1] of parts) {
        if (x1 - x0 < 0.35) continue;
        const n = Math.max(1, Math.round((x1 - x0) / 0.95)), step = (x1 - x0) / n;
        for (let i = 0; i < n; i++) {
          const l = x0 + step * i + 0.09, r = x0 + step * (i + 1) - 0.09;
          frame(l, r, 0.2, 0.78, line);
          frame(l, r, 1.08, high - 0.24, line);
        }
        add(g, board(x1 - x0, 0.05, 0.034, "x", 0.012), line, (x0 + x1) / 2, 0.92, 0.017);
      }
      break;
    }
    case "padded": {
      const colour = kit.fabric(shade(paint, 0.86)), rows = 4, top = Math.min(high - 0.3, 2.2);
      for (const [x0, x1] of parts) {
        const wide = x1 - x0, n = Math.max(1, Math.round(wide / 0.7)), step = wide / n;
        if (wide < 0.3) continue;
        for (let i = 0; i < n; i++) for (let k = 0; k < rows; k++) {
          add(g, cushion(step - 0.006, top / rows - 0.006, 0.05, 0.022, 0.012), colour, x0 + step * (i + 0.5), (top / rows) * (k + 0.5), 0.025);
        }
        add(g, board(wide, 0.03, 0.06, "x"), kit.wood(), (x0 + x1) / 2, top + 0.015, 0.03);
        add(g, board(wide - 0.1, 0.01, 0.02), kit.glow(), (x0 + x1) / 2, top + 0.035, 0.03);
      }
      break;
    }
  }

  // The pictures hang in the middle of the free part.
  const [from, to] = seen(a, b), mid = (from + to) / 2, free = to - from;
  const z = design === "plain" ? 0 : 0.04;
  const picture = (x: number, y: number, w: number, h: number, n: number) => {
    add(g, board(w + 0.05, h + 0.05, 0.028), kit.wood("walnut"), x, y, z + 0.014);
    add(g, new THREE.PlaneGeometry(w, h), kit.gloss(kit.c.daylight), x, y, z + 0.0295);
    // The texture position of a plane goes from 0 to 1, so the drawing fills the frame.
    add(g, new THREE.PlaneGeometry(w - 0.12, h - 0.12), kit.art(n), x, y, z + 0.031);
  };
  if (art === "one" && free > 0.9) picture(mid, 1.62, Math.min(1.1, free - 0.3), 0.75, 0);
  if (art === "three" && free > 1) {
    const w = Math.min(0.48, (free - 0.3) / 3 - 0.08);
    [0, 1, 2].forEach((i) => picture(mid + (i - 1) * (w + 0.13), 1.6, w, w * 1.4, i));
  }
  if (art === "gallery" && free > 1.2) {
    // Six frames of different sizes around one centre.
    for (const [i, [x, y, w, h]] of [[-0.42, 1.78, 0.4, 0.5], [0.04, 1.86, 0.36, 0.28], [0.42, 1.8, 0.28, 0.4], [-0.36, 1.27, 0.28, 0.36], [0.02, 1.42, 0.36, 0.46], [0.42, 1.33, 0.3, 0.38]].entries()) picture(mid + x, y, w, h, i);
  }
  if (art === "shelves" && free > 0.9) {
    const w = Math.min(1.3, free - 0.2);
    for (const [k, y] of [1.35, 1.75].entries()) {
      add(g, board(w, 0.035, 0.2, "x"), kit.wood("walnut"), mid, y, z + 0.1);
      const side = k ? -1 : 1, books = [CLAY[0], kit.c.linen, kit.c.woodDark, shade(kit.c.outside, 0.7), kit.c.custom, kit.c.black];
      books.forEach((colour, i) => {
        const h = 0.17 + ((i * 7 + k * 3) % 5) * 0.014;
        add(g, board(0.028, h, 0.13), kit.paint(colour), mid + side * (w / 2 - 0.1 - i * 0.032), y + 0.018 + h / 2, z + 0.1);
      });
      const pot = kit.model("vase", 0.11, 0.21, 0.11);
      if (pot) { pot.position.set(mid - side * w * 0.3, y + 0.018, z + 0.1); g.add(pot); }
      add(g, new THREE.SphereGeometry(0.045, 24, 16), kit.brass(), mid - side * w * 0.06, y + 0.062, z + 0.1);
    }
  }
  if (art in ART_MODELS) {
    const size = ART_MODELS[art as keyof typeof ART_MODELS];
    // Lower on a short wall, so it never touches the curtains.
    const s = Math.min(1, (free - 0.2) / size.w), model = s > 0.4 ? kit.model(art as keyof typeof ART_MODELS, size.w * s, size.h * s, size.d) : null;
    if (model) { model.position.set(mid, 1.6 - (size.h * s) / 2, z + size.d / 2); g.add(model); }
  }
  if (art === "mirror" && free > 0.7) {
    const r = Math.min(0.42, free / 2 - 0.1);
    add(g, new THREE.CylinderGeometry(r + 0.02, r + 0.02, 0.026, 64), kit.brass(), mid, 1.58, z + 0.013, [Math.PI / 2, 0, 0]);
    add(g, new THREE.CylinderGeometry(r, r, 0.03, 64), kit.mirror(), mid, 1.58, z + 0.014, [Math.PI / 2, 0, 0]);
  }

  // A low board where the wall meets the floor.
  for (const [x0, x1] of clearParts(length, holes.filter((h) => h.bottom < 0.05))) {
    add(g, board(x1 - x0, 0.08, 0.014, "x", 0.004), kit.paint(shade(paint, 1.04), 0.5), (x0 + x1) / 2, 0.04, 0.007 + (design === "plain" || design === "classic" ? 0 : 0.03));
  }
  return g;
}

/** Curtains beside a window, from the ceiling to the floor. */
export function buildCurtains(kit: Kit, colour: string, length: number, high: number, window: Hole): THREE.Group {
  const g = new THREE.Group();
  const from = Math.max(0.03, window.from - 0.28), to = Math.min(length - 0.03, window.to + 0.28);
  const wide = Math.min(0.62, (to - from) * 0.26), tall = high - 0.16;
  for (const [x, w] of [[from + wide / 2, wide], [to - wide / 2, wide]]) {
    const cloth = new THREE.PlaneGeometry(w, tall, 150, 1);
    const p = cloth.attributes.position, uv = cloth.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const along = p.getX(i) + w / 2;
      p.setZ(i, Math.sin(along * 78 + Math.sin(along * 9)) * 0.034 + Math.sin(along * 23 + 1) * 0.008);
      uv.setXY(i, along * 1.6, p.getY(i));
    }
    cloth.computeVertexNormals();
    add(g, cloth, kit.lattice(colour), x, tall / 2 + 0.02, 0.1);
  }
  const thin = add(g, new THREE.PlaneGeometry(to - from, tall), kit.sheer(), (from + to) / 2, tall / 2 + 0.02, 0.055);
  thin.castShadow = false;
  add(g, board(to - from + 0.06, 0.24, 0.19, "x", 0.004), kit.paint(kit.c.wall), (from + to) / 2, high - 0.12, 0.095);
  return g;
}

/** One wall of a room: its design, its curtains and the cooler. `holesOn` gives the openings of a side, from its left or top end. */
export function buildRoomWall(
  kit: Kit, r: Room, side: Side, rooms: Record<string, RoomLook>, walls: Record<string, Wall>, high: number, colour: string,
  holesOn: (side: Side) => { window: boolean; hole: Hole }[],
): THREE.Group {
  const lengthOf = (s: Side) => boundary(r, s).to - boundary(r, s).from, length = lengthOf(side);
  const { design, art } = wallLook(r, side, rooms, walls), look = rooms[r.id];
  const flip = side === "bottom" || side === "left";
  const holes = holesOn(side).map(({ window, hole }) => ({ window, hole: flip ? { ...hole, from: length - hole.to, to: length - hole.from } : hole }));
  const wall = buildWall(kit, design, art, length, high, holes.map((h) => h.hole), colour, !!look && hasCurtains(r.type));
  if (!look || !hasCurtains(r.type)) return wall;
  for (const { window, hole } of holes) if (window) wall.add(buildCurtains(kit, look.curtain ?? LOOKS[look.look].curtain, length, high, hole));
  // High on a wall with enough free space, but not on the designed one.
  const free = (s: Side) => clearParts(lengthOf(s), holesOn(s).map((h) => h.hole)).find(([p, q]) => q - p > 1.3);
  const cool = SIDES.filter((s) => s !== look.feature && free(s) && wallLook(r, s, rooms, walls).design === "plain");
  const space = free(side);
  if (cool[cool.length - 1] === side && space && r.type !== "dining") {
    const ac = buildAc(kit), mid = (space[0] + space[1]) / 2;
    ac.position.set(flip ? length - mid : mid, high - 0.36, 0);
    wall.add(ac);
  }
  return wall;
}

/** The ceiling, seen from inside. The centre of the room is at 0, 0. */
export function buildCeiling(kit: Kit, w: number, d: number, high: number, cove: boolean, fan: boolean): THREE.Group {
  const g = new THREE.Group();
  const white = kit.paint(shade(kit.c.daylight, 0.98), 0.95);
  add(g, new THREE.PlaneGeometry(w, d), white, 0, high - 0.004, 0, [Math.PI / 2, 0, 0]);
  const edge = Math.min(0.55, w * 0.15, d * 0.15);
  if (cove) {
    // A flat ceiling with one thin line around it.
    const line = kit.paint(shade(kit.c.daylight, 0.76), 1), x = w / 2 - edge, z = d / 2 - edge;
    strips(g, [-1, 1].flatMap((s) => [[0, high - 0.005, s * z, 2 * x, 0.004, 0.012], [s * x, high - 0.005, 0, 0.012, 0.004, 2 * z]]), line);
  }
  const nx = Math.max(1, Math.round(w / 2.2)), nz = Math.max(1, Math.round(d / 2.2));
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const x = nx === 1 ? 0 : -w / 2 + edge * 1.7 + (i * (w - edge * 3.4)) / (nx - 1), z = nz === 1 ? 0 : -d / 2 + edge * 1.3 + (k * (d - edge * 2.6)) / (nz - 1);
    // The fan hangs in the middle.
    if (fan && Math.abs(x) < 0.5 && Math.abs(z) < 0.5) continue;
    if ((i + k) % 2) {
      add(g, board(0.17, 0.012, 0.1), kit.steel(), x, high - 0.004, z);
      for (const s of [-1, 1]) add(g, board(0.062, 0.014, 0.07), kit.glow(4), x + s * 0.038, high - 0.005, z);
    } else {
      add(g, new THREE.CylinderGeometry(0.052, 0.052, 0.012, 32), kit.steel(), x, high - 0.004, z);
      add(g, new THREE.CylinderGeometry(0.042, 0.042, 0.014, 28), kit.glow(4), x, high - 0.005, z);
    }
    const beam = new THREE.Object3D();
    beam.position.set(x, high - 0.03, z);
    beam.userData.beam = 9;
    g.add(beam);
  }
  if (fan) {
    const f = new THREE.Group();
    f.name = "fan";
    g.add(f);
    const y = high - 0.32, body = kit.paint(shade(kit.c.daylight, 0.98), 0.35);
    add(f, new THREE.CylinderGeometry(0.06, 0.075, 0.07, 32), body, 0, high - 0.035, 0);
    add(f, new THREE.CylinderGeometry(0.014, 0.014, 0.26, 12), body, 0, high - 0.17, 0);
    add(f, new THREE.CylinderGeometry(0.1, 0.075, 0.09, 36), body, 0, y, 0);
    const blade = new THREE.Shape();
    blade.moveTo(0.06, -0.045);
    blade.bezierCurveTo(0.25, -0.085, 0.5, -0.065, 0.62, -0.012);
    blade.bezierCurveTo(0.5, 0.055, 0.25, 0.06, 0.06, 0.045);
    for (let i = 0; i < 3; i++) {
      const arm = new THREE.Group();
      arm.rotation.y = (i * Math.PI * 2) / 3 + 0.4;
      arm.position.y = y;
      add(arm, new THREE.ExtrudeGeometry(blade, { depth: 0.008, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 18 }), body, 0, 0, 0, [Math.PI / 2 + 0.14, 0, 0]);
      f.add(arm);
    }
  }
  // The ceiling must not stop the light of the lamps below it.
  g.traverse((o) => { o.castShadow = false; });
  return g;
}

/** An air conditioner, high on a wall. */
export function buildAc(kit: Kit): THREE.Group {
  const g = new THREE.Group(), body = kit.gloss(kit.c.daylight);
  add(g, board(0.92, 0.3, 0.21, "x", 0.05), body, 0, 0, 0.105);
  add(g, board(0.8, 0.045, 0.012), kit.paint(shade(kit.c.outside, 0.75)), 0, -0.105, 0.207, [0.35, 0, 0]);
  return g;
}
