import * as THREE from "three";
import { isInside, overlaps, toLine, toRing, type Around, type NearBuilding, type Spot } from "./area.ts";
import type { Building } from "./facade.ts";
import { homeCentre } from "./home.ts";
import { add, sequence, type Kit } from "./kit.ts";
import { OPEN_AIR } from "./materials.ts";
import { asphalt, bark, Boxes, leaves, paving, streetLamp, windowGlass, WINDOWS } from "./outdoors.ts";
import { car, treeShapes, type Blocker, type Street } from "./street.ts";

// The real buildings and roads around a home. The map gives the outlines, the heights and the roads.
// The walls, the windows, the trees, the lamps and the cars are an example.

const STOREY = 3.1;
/** Closer than this, a building has frames, sills and balconies. */
const DETAIL = 95;
/** Closer than this, one building can go out of the view. The buildings behind are one drawing. */
const SINGLE = 150;
/** Trees, lamps and cars stand only here. */
const GREEN = 110;
const TREES = 80, CARS = 6;

/** One side of a building: a line on the ground, and the direction to the outside. */
type Side = { x: number; z: number; dx: number; dz: number; nx: number; nz: number; long: number };

function sidesOf(ring: Spot[]): Side[] {
  const area = ring.reduce((sum, [x, z], i) => { const [u, v] = ring[(i + 1) % ring.length]; return sum + x * v - u * z; }, 0), out = area > 0 ? 1 : -1;
  return ring.flatMap(([x, z], i) => {
    const [u, v] = ring[(i + 1) % ring.length], long = Math.hypot(u - x, v - z);
    if (long < 0.05) return [];
    const dx = (u - x) / long, dz = (v - z) / long;
    return [{ x, z, dx, dz, nx: dz * out, nz: -dx * out, long }];
  });
}

/** A flat part on a side: from `start` to `end` along it, and `away` metres out of it. */
function pane(boxes: Boxes, look: THREE.Material, s: Side, start: number, end: number, low: number, high: number, away: number, fit = false, back = false) {
  const at = (along: number, y: number): [number, number, number] => [s.x + s.dx * along + s.nx * away, y, s.z + s.dz * along + s.nz * away];
  boxes.sheet(look, [at(start, low), at(end, low), at(end, high), at(start, high)], back ? [-s.nx, 0, -s.nz] : [s.nx, 0, s.nz],
    fit ? [[0, 0], [1, 0], [1, 1], [0, 1]] : [[start, low], [end, low], [end, high], [start, high]], [0, 1, 2, 0, 2, 3]);
}

/** A bar on a side, between two distances out of it. */
function bar(boxes: Boxes, look: THREE.Material, s: Side, start: number, end: number, low: number, high: number, from: number, to: number, back = false) {
  const at = (along: number, y: number, away: number): [number, number, number] => [s.x + s.dx * along + s.nx * away, y, s.z + s.dz * along + s.nz * away];
  pane(boxes, look, s, start, end, low, high, to);
  if (back) pane(boxes, look, s, start, end, low, high, from, false, true);
  for (const [y, up] of [[high, 1], [low, -1]])
    boxes.sheet(look, [at(start, y, from), at(end, y, from), at(end, y, to), at(start, y, to)], [0, up, 0], [[start, from], [end, from], [end, to], [start, to]], [0, 1, 2, 0, 2, 3]);
  for (const [along, way] of [[start, -1], [end, 1]])
    boxes.sheet(look, [at(along, low, from), at(along, low, to), at(along, high, to), at(along, high, from)], [s.dx * way, 0, s.dz * way], [[from, low], [to, low], [to, high], [from, high]], [0, 1, 2, 0, 2, 3]);
}

function block(kit: Kit, boxes: Boxes, { ring, height }: NearBuilding, y: number, near: boolean) {
  // The same building always gets the same look.
  const random = sequence(Math.abs(Math.round(height * 31 + ring.length * 977 + toRing([0, 0], ring) * 13)) + 7);
  const floors = Math.max(1, Math.round(height / STOREY)), storey = height / floors, top = y + height;
  // No brick: that is the look of the building of this home.
  const wall = kit.surface("plaster", 0.9, OPEN_AIR.houses[Math.floor(random() * OPEN_AIR.houses.length)]);
  const trim = kit.surface("plaster", 0.85, OPEN_AIR.trim), stone = kit.surface("stoneWall", 0.92), black = kit.black();
  // A high tower has wide windows, one next to the other.
  const tower = floors > 14, cell = tower ? 2.6 : 3.4, open = random() < 0.65 ? 2 + Math.floor(random() * 2) : 0;
  const flat = ring.map(([x, z]) => new THREE.Vector2(x, z)), roof = THREE.ShapeUtils.triangulateShape(flat, []).flat();
  if (roof.length) boxes.sheet(kit.concrete(), ring.map(([x, z]) => [x, top, z]), [0, 1, 0], ring.map(([x, z]) => [x, z]), roof);
  for (const s of sidesOf(ring)) {
    // The wall also closes a small step between the building and the land.
    pane(boxes, wall, s, 0, s.long, y - 0.5, top + 0.8, 0);
    pane(boxes, wall, s, 0, s.long, top, top + 0.8, -0.18, false, true);
    bar(boxes, trim, s, 0, s.long, top + 0.8, top + 0.88, -0.24, 0.06, true);
    pane(boxes, stone, s, 0, s.long, y - 0.5, y + 0.6, 0.04);
    const count = Math.floor((s.long - 0.8) / cell), first = (s.long - count * cell) / 2;
    for (let floor = 0; floor < floors; floor++) {
      const base = y + floor * storey;
      if (floor && near) bar(boxes, trim, s, 0, s.long, base - 0.08, base + 0.08, 0, 0.07);
      else if (floor && !tower) pane(boxes, trim, s, 0, s.long, base - 0.08, base + 0.08, 0.05);
      for (let i = 0; i < count; i++) {
        const mid = first + (i + 0.5) * cell, balcony = near && !tower && floor > 0 && open > 0 && i % open === 0;
        const half = tower ? 1.1 : balcony ? 1 : 0.75, low = base + (balcony ? 0.1 : tower ? 0.6 : 0.95), high = base + Math.min(2.3, storey - 0.3);
        pane(boxes, windowGlass(kit, Math.floor(random() * WINDOWS)), s, mid - half, mid + half, low, high, 0.06, true);
        if (!near) continue;
        for (const side of [-1, 1]) bar(boxes, trim, s, mid + side * (half + 0.05) - 0.05, mid + side * (half + 0.05) + 0.05, low, high + 0.1, 0, 0.1);
        bar(boxes, trim, s, mid - half, mid + half, high, high + 0.1, 0, 0.1);
        pane(boxes, black, s, mid - 0.03, mid + 0.03, low, high, 0.08);
        if (!balcony) { bar(boxes, trim, s, mid - half - 0.12, mid + half + 0.12, low - 0.08, low, 0, 0.17); continue; }
        bar(boxes, trim, s, mid - 1.35, mid + 1.35, base - 0.08, base + 0.09, 0, 1.2);
        pane(boxes, kit.glass(), s, mid - 1.35, mid + 1.35, base + 0.12, base + 1.05, 1.17);
        bar(boxes, kit.steel(), s, mid - 1.35, mid + 1.35, base + 1.05, base + 1.1, 1.14, 1.2);
        for (const side of [-1.33, 1.33]) bar(boxes, kit.steel(), s, mid + side - 0.02, mid + side + 0.02, base + 1.05, base + 1.1, 0, 1.17);
      }
    }
  }
}

/** A strip on the ground along a line, with round corners. */
function strip(boxes: Boxes, look: THREE.Material, line: Spot[], width: number, y: number) {
  const flat = (points: Spot[], index: number[]) => boxes.sheet(look, points.map(([x, z]) => [x, y, z]), [0, 1, 0], points.map(([x, z]) => [x, z]), index);
  line.forEach(([x, z], i) => {
    const r = width / 2, round = Array.from({ length: 14 }, (_, k): Spot => [x + Math.cos((k / 7) * Math.PI) * r, z + Math.sin((k / 7) * Math.PI) * r]);
    flat(round, Array.from({ length: 12 }, (_, k) => [0, k + 1, k + 2]).flat());
    const next = line[i + 1], long = next && Math.hypot(next[0] - x, next[1] - z);
    if (!long) return;
    const nx = (-(next[1] - z) / long) * r, nz = ((next[0] - x) / long) * r;
    flat([[x + nx, z + nz], [next[0] + nx, next[1] + nz], [next[0] - nx, next[1] - nz], [x - nx, z - nz]], [0, 1, 2, 0, 2, 3]);
  });
}

/** Points along a line, one each `step` metres, with the direction of the line. */
function* along(line: Spot[], step: number, first = step / 2) {
  let left = first;
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]], long = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / long, dz = (b[1] - a[1]) / long;
    for (; left < long; left += step) yield { x: a[0] + dx * left, z: a[1] + dz * left, dx, dz };
    left -= long;
  }
}

/** `around` is null while the map loads: then there is only the paving around the building. */
export function surroundings(kit: Kit, building: Building, around: Around | null): Street {
  const group = new THREE.Group(), blockers: Blocker[] = [], c = homeCentre(building.storeys[0].level), y = building.bottom;
  const w = c.w / 2 + 0.9, d = c.d / 2 + 0.9, plot: Spot[] = [[-w, -d], [w, -d], [w, d], [-w, d]];
  const ground = new Boxes(), pave = paving(kit), tar = asphalt(kit);
  ground.add(pave, 0, y + 0.03, 0, w * 2, 0.1, d * 2);
  if (!around) return { group: group.add(ground.build()), blockers };

  // The home takes the place of a building that stands on its plot.
  const buildings = around.buildings.filter(({ ring }) => !overlaps(ring, plot)), far = new Boxes();
  for (const one of buildings) {
    const away = toRing([0, 0], one.ring);
    if (away > SINGLE) { block(kit, far, one, y, false); continue; }
    const boxes = new Boxes();
    block(kit, boxes, one, y, away < DETAIL && one.height < 60);
    const thing = boxes.build();
    group.add(thing);
    blockers.push({ thing, box: new THREE.Box3().setFromObject(thing), ring: one.ring });
  }
  const behind = far.build();
  // The shadows reach only the near buildings.
  for (const mesh of behind.children) mesh.castShadow = false;
  group.add(behind);

  const { roads } = around, streets = roads.filter((r) => r.kind === "street"), paint = kit.paint(OPEN_AIR.line, 0.8);
  for (const { line, width, kind } of roads) {
    if (kind === "street") strip(ground, pave, line, width + 3, y + 0.03);
    strip(ground, kind === "path" ? pave : tar, line, width, y + (kind === "path" ? 0.045 : kind === "lane" ? 0.055 : 0.065));
  }
  for (const { line, width } of streets) if (width > 6) for (const { x, z, dx, dz } of along(line, 5)) {
    // No line on a crossing.
    if (streets.some((other) => other.line !== line && other.line.some((p, i) => i && toLine([x, z], other.line[i - 1], p) < other.width / 2 + 1))) continue;
    dash(ground, paint, x, z, dx, dz, y + 0.08);
  }

  const taken: Spot[] = [];
  const free = (at: Spot, room: number, apart: number) =>
    Math.hypot(...at) < GREEN && toRing(at, plot) > room + 1 && !taken.some((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) < apart)
    && !buildings.some(({ ring }) => isInside(ring, at) || toRing(at, ring) < room)
    && !roads.some(({ line, width }) => line.some((p, i) => i && toLine(at, line[i - 1], p) < width / 2 + 0.3));
  const random = sequence(4217), shapes = treeShapes(), leaf = leaves(kit), trunk = bark(kit), black = kit.black();
  const put = (thing: THREE.Object3D, x: number, z: number, turn: number) => {
    thing.position.set(x, y, z);
    thing.rotation.y = turn;
    group.add(thing);
    thing.updateMatrixWorld(true);
    blockers.push({ thing, box: new THREE.Box3().setFromObject(thing) });
  };
  for (const { line, width } of streets) for (const { x, z, dx, dz } of along(line, 26)) for (const s of [-1, 1]) {
    const off = width / 2 + 0.8, at: Spot = [x - dz * off * s, z + dx * off * s];
    if (!free(at, 1, 14)) continue;
    taken.push(at);
    // Each lamp is its own thing, so it can go out of the view when it stands at the camera.
    const lamp = new Boxes();
    lamp.add(black, 0, 2.6, 0, 0.09, 5.2, 0.09);
    lamp.add(streetLamp(kit), 0, 5.25, 0, 0.42, 0.1, 0.42);
    put(lamp.build(), at[0], at[1], 0);
  }
  let trees = 0, cars = 0;
  const plant = (at: Spot, room: number, apart: number) => {
    const size = 0.8 + random() * 0.5, turn = random() * 6;
    if (trees >= TREES || !free(at, room, apart)) return;
    taken.push(at);
    trees++;
    const shape = shapes[Math.floor(random() * shapes.length)], tree = new THREE.Group();
    add(tree, shape.wood, trunk);
    add(tree, shape.crown, leaf);
    tree.scale.setScalar(size);
    put(tree, at[0], at[1], turn);
  };
  for (const { line, width } of roads) for (const { x, z, dx, dz } of along(line, 9)) for (const s of [-1, 1]) {
    const off = width / 2 + 2.6 + random() * 1.5;
    plant([x - dz * off * s, z + dx * off * s], 2.6, 6);
  }
  // Some more on the open ground.
  for (let i = 0; i < 90; i++) plant([(random() * 2 - 1) * GREEN * 0.8, (random() * 2 - 1) * GREEN * 0.8], 4, 11);
  for (const { line, width } of streets) for (const { x, z, dx, dz } of along(line, 37, 12)) {
    const at: Spot = [x - dz * (width / 2 - 1.2), z + dx * (width / 2 - 1.2)];
    if (cars >= CARS || Math.hypot(...at) > GREEN || toRing(at, plot) < 3 || taken.some((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) < 1.5)) continue;
    taken.push(at);
    put(car(kit, OPEN_AIR.cars[cars++ % OPEN_AIR.cars.length]), at[0], at[1], -Math.atan2(dz, dx));
  }
  group.add(ground.build());
  return { group, blockers };
}

/** One short line of paint on a road. */
function dash(boxes: Boxes, look: THREE.Material, x: number, z: number, dx: number, dz: number, y: number) {
  const points = [[-1.1, -0.065], [1.1, -0.065], [1.1, 0.065], [-1.1, 0.065]].map(([a, b]): [number, number, number] => [x + dx * a - dz * b, y, z + dz * a + dx * b]);
  boxes.sheet(look, points, [0, 1, 0], points.map(([u, , v]) => [u, v]), [0, 1, 2, 0, 2, 3]);
}
