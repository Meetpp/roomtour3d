import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Building } from "./facade.ts";
import type { Spot } from "./area.ts";
import { homeCentre, type Home } from "./home.ts";
import { add, sequence, type Kit } from "./kit.ts";
import { OPEN_AIR } from "./materials.ts";
import { asphalt, bark, Boxes, carPaint, grass, leaves, paving, streetLamp, windowGlass, WINDOWS } from "./outdoors.ts";

// An example of a neighbourhood: the garden, the road, the houses next door, trees, cars and lamps.
// In this file +z is the front of the home, and the group turns to the side with the main door.

/** A thing that can stand between the camera and the home. The view then hides it. */
export type Blocker = { box: THREE.Box3; thing: THREE.Object3D; /** The outline of a real building. It is often not a box. */ ring?: Spot[] };
export type Street = { group: THREE.Group; blockers: Blocker[] };

const LAND = 260;
/** How far the street goes on each side of the home. */
const REACH = 90;
const ROAD = 7;
const WALK = 2;
/** The garden in front of the home, at its sides and behind it. */
const FRONT = 6.5, SIDE = 3.5, BACK = 4;

/** The land to the horizon. Its colour changes slowly, so nobody sees that the picture repeats. */
export function land(kit: Kit, y: number, size = LAND) {
  const shape = new THREE.RingGeometry(0, LAND, 72, 60).rotateX(-Math.PI / 2), p = shape.attributes.position, uv = shape.attributes.uv, colours: number[] = [];
  for (let i = 0; i < p.count; i++) {
    // More points near the home.
    const part = Math.hypot(p.getX(i), p.getZ(i)) / LAND * (size / LAND), x = p.getX(i) * part, z = p.getZ(i) * part;
    p.setXYZ(i, x, 0, z);
    uv.setXY(i, x, z);
    const spot = 0.9 + 0.13 * Math.sin(x * 0.31 + Math.sin(z * 0.23) * 2) * Math.sin(z * 0.27 + Math.sin(x * 0.17) * 2);
    colours.push(spot * 1.03, spot, spot * 0.94);
  }
  shape.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  const mesh = new THREE.Mesh(shape, grass(kit));
  mesh.position.y = y;
  mesh.receiveShadow = true;
  return mesh;
}

/** Sheets with leaves around some points. The light falls on them as on one round crown. */
function crown(random: () => number, balls: [THREE.Vector3, number][], count: number, size: number) {
  const middle = balls.reduce((sum, [at]) => sum.add(at), new THREE.Vector3()).divideScalar(balls.length);
  const low = Math.min(...balls.map(([at, r]) => at.y - r)), high = Math.max(...balls.map(([at, r]) => at.y + r));
  const p: number[] = [], n: number[] = [], t: number[] = [], c: number[] = [], index: number[] = [];
  const turn = new THREE.Quaternion(), corner = new THREE.Vector3(), out = new THREE.Vector3();
  for (const [ball, r] of balls) for (let i = 0; i < count; i++) {
    const up = random() * 2 - 1, round = random() * Math.PI * 2, flat = Math.sqrt(1 - up * up), away = r * (0.55 + 0.45 * Math.sqrt(random()));
    const at = new THREE.Vector3(Math.cos(round) * flat, up * 0.85, Math.sin(round) * flat).multiplyScalar(away).add(ball);
    turn.setFromEuler(new THREE.Euler(random() * 6.3, random() * 6.3, random() * 6.3));
    const s = size * (0.7 + random() * 0.6), first = p.length / 3;
    // The inside and the lower part of a crown get less light.
    const light = (0.45 + 0.55 * ((at.y - low) / (high - low))) * (0.7 + 0.3 * (away / r)) * (0.85 + random() * 0.3);
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      corner.set((u - 0.5) * s, (v - 0.5) * s, 0).applyQuaternion(turn).add(at);
      out.copy(corner).sub(middle).normalize().lerp(new THREE.Vector3(corner.x - ball.x, corner.y - ball.y, corner.z - ball.z).normalize(), 0.5).normalize();
      p.push(corner.x, corner.y, corner.z);
      n.push(out.x, out.y, out.z);
      t.push(u, v);
      c.push(light, light, light * 0.95);
    }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const shape = new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(p, 3)).setAttribute("normal", new THREE.Float32BufferAttribute(n, 3))
    .setAttribute("uv", new THREE.Float32BufferAttribute(t, 2)).setAttribute("color", new THREE.Float32BufferAttribute(c, 3)).setIndex(index);
  shape.userData.shared = true;
  return shape;
}

type Tree = { wood: THREE.BufferGeometry; crown: THREE.BufferGeometry };
let trees: Tree[] | null = null;
let bushShape: THREE.BufferGeometry | null = null;
/** Some trees of about 6 m. One time for the page. */
export function treeShapes() {
  return trees ??= [3, 8, 21, 34].map((seed) => {
    const random = sequence(seed * 977), wood: THREE.BufferGeometry[] = [], balls: [THREE.Vector3, number][] = [];
    const limb = (from: THREE.Vector3, to: THREE.Vector3, r1: number, r2: number) => {
      const way = to.clone().sub(from), shape = new THREE.CylinderGeometry(r2, r1, way.length(), 8, 1, true);
      shape.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize())).translate(...from.clone().add(to).multiplyScalar(0.5).toArray());
      wood.push(shape);
    };
    const fork = new THREE.Vector3((random() - 0.5) * 0.4, 1.9 + random() * 0.6, (random() - 0.5) * 0.4), top = fork.clone().add(new THREE.Vector3((random() - 0.5) * 0.6, 2.1, (random() - 0.5) * 0.6));
    limb(new THREE.Vector3(), fork, 0.17, 0.12);
    limb(fork, top, 0.12, 0.04);
    balls.push([top.clone().setY(top.y + 0.3), 1.15]);
    for (let i = 0; i < 6; i++) {
      const turn = i * 1.05 + random() * 0.6, reach = 1.1 + random() * 0.6;
      const end = fork.clone().add(new THREE.Vector3(Math.cos(turn) * reach, 0.7 + random() * 1.4, Math.sin(turn) * reach));
      limb(fork, end, 0.08, 0.025);
      balls.push([end, 0.85 + random() * 0.4]);
    }
    const trunk = mergeGeometries(wood);
    trunk.userData.shared = true;
    return { wood: trunk, crown: crown(random, balls, 46, 1.05) };
  });
}

export function car(kit: Kit, hex: string) {
  const group = new THREE.Group(), paint = carPaint(kit, hex), glass = windowGlass(kit, 3), black = kit.black();
  const side = (points: number[][], shape: THREE.Shape | THREE.Path = new THREE.Shape()) => {
    points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
    shape.closePath();
    return shape;
  };
  const slab = (shape: THREE.Shape, wide: number, look: THREE.Material, round = 0.05) =>
    add(group, new THREE.ExtrudeGeometry(shape, { depth: wide - round * 2, bevelSize: round, bevelThickness: round, bevelSegments: 3, curveSegments: 14 }).translate(0, 0, -wide / 2 + round), look);
  const body = new THREE.Shape();
  body.moveTo(-2, 0.3);
  body.lineTo(-1.68, 0.3); body.absarc(-1.28, 0.33, 0.4, Math.PI, 0, true);
  body.lineTo(0.9, 0.3); body.absarc(1.3, 0.33, 0.4, Math.PI, 0, true);
  body.lineTo(2, 0.3);
  body.quadraticCurveTo(2.12, 0.5, 2, 0.68);
  body.quadraticCurveTo(1.6, 0.86, 1, 0.9);
  body.lineTo(-1.85, 0.96);
  body.quadraticCurveTo(-2.1, 0.8, -2, 0.3);
  slab(body, 1.74, paint);
  const cabin = side([[1, 0.88], [0.25, 1.4], [-1.25, 1.44], [-1.85, 0.94]]) as THREE.Shape;
  cabin.holes.push(side([[0.72, 0.95], [0.18, 1.33], [-0.35, 1.35], [-0.35, 0.95]], new THREE.Path()), side([[-0.45, 0.95], [-0.45, 1.35], [-1.18, 1.36], [-1.6, 1]], new THREE.Path()));
  slab(cabin, 1.5, paint, 0.03);
  slab(side([[0.86, 0.92], [0.22, 1.36], [-1.22, 1.39], [-1.72, 0.97]]) as THREE.Shape, 1.46, glass, 0.01);
  for (const [x, y, long, turn] of [[0.65, 1.15, 0.78, -0.61], [-1.58, 1.2, 0.66, 0.7]]) add(group, new THREE.BoxGeometry(long, 0.02, 1.3), glass, x + (x > 0 ? 0.03 : -0.03), y + 0.03, 0, [0, 0, turn]);
  for (const x of [-1.28, 1.3]) for (const z of [-0.78, 0.78]) {
    add(group, new THREE.CylinderGeometry(0.33, 0.33, 0.2, 24), black, x, 0.33, z, [Math.PI / 2, 0, 0]);
    add(group, new THREE.CylinderGeometry(0.2, 0.2, 0.22, 10), kit.steel(), x, 0.33, z, [Math.PI / 2, 0, 0]);
  }
  for (const z of [-0.62, 0.62]) {
    add(group, new THREE.BoxGeometry(0.1, 0.13, 0.34), kit.steel(), 2.01, 0.66, z);
    add(group, new THREE.BoxGeometry(0.08, 0.14, 0.3), kit.paint(OPEN_AIR.tail, 0.3), -2.03, 0.78, z);
  }
  add(group, new THREE.BoxGeometry(0.06, 0.16, 1.1), black, 2.06, 0.42, 0);
  return group;
}

/** A building of a neighbour. `front` is 1 when its street side looks to +z. */
function neighbour(kit: Kit, random: () => number, x: number, z: number, y: number, w: number, d: number, floors: number, front: number, simple: boolean) {
  const boxes = new Boxes(), storey = 3.1, h = floors * storey, brick = random() < 0.28;
  const wall = brick ? kit.surface("oldBrick", 0.92) : kit.surface("plaster", 0.9, OPEN_AIR.houses[Math.floor(random() * OPEN_AIR.houses.length)]);
  const trim = kit.surface("plaster", 0.85, OPEN_AIR.trim), black = kit.black(), roof = kit.concrete(), wood = kit.wood("walnut");
  boxes.add(wall, x, y + h / 2, z, w, h, d);
  boxes.add(kit.surface("stoneWall", 0.92), x, y + 0.3, z, w + 0.08, 0.6, d + 0.08);
  boxes.add(roof, x, y + h + 0.02, z, w - 0.1, 0.06, d - 0.1);
  for (const s of [-1, 1]) {
    boxes.add(wall, x, y + h + 0.4, z + s * (d / 2 - 0.08), w, 0.8, 0.16);
    boxes.add(wall, x + s * (w / 2 - 0.08), y + h + 0.4, z, 0.16, 0.8, d);
    boxes.add(trim, x, y + h + 0.82, z + s * (d / 2 - 0.08), w + 0.1, 0.08, 0.26);
    boxes.add(trim, x + s * (w / 2 - 0.08), y + h + 0.82, z, 0.26, 0.08, d + 0.1);
  }
  boxes.add(wall, x + w * 0.2, y + h + 1.1, z - d * 0.15, 2.8, 2.2, 2.4);
  boxes.add(trim, x + w * 0.2, y + h + 2.25, z - d * 0.15, 3.1, 0.12, 2.7);
  const open = random() < 0.7 ? Math.floor(random() * 2) : -1;
  for (let floor = 0; floor < floors; floor++) {
    const base = y + floor * storey;
    if (floor) boxes.add(trim, x, base, z, w + 0.12, 0.16, d + 0.12);
    // The street side and the garden side, then the two other sides.
    for (const [flat, side] of [[true, front], [true, -front], [false, 1], [false, -1]] as const) {
      const long = flat ? w : d, count = Math.max(1, Math.floor(long / (flat ? 3.1 : 4)));
      if (simple && !(flat && side === front)) continue;
      for (let i = 0; i < count; i++) {
        const along = ((i + 0.5) / count - 0.5) * long, street = flat && side === front, balcony = street && floor > 0 && i % 2 === open;
        const door = street && !floor && i === Math.floor(count / 2), wide = door ? 1.1 : balcony ? 2 : 1.5, low = door || balcony ? 0.1 : 0.95, high = 2.25;
        const put = (look: THREE.Material, at: number, up: number, width: number, height: number, thick: number, away: number, fit = false) => {
          const off = side * ((flat ? d : w) / 2 + away);
          if (flat) boxes.add(look, x + along + at, base + up, z + off, width, height, thick, fit);
          else boxes.add(look, x + off, base + up, z + along + at, thick, height, width, fit);
        };
        put(door ? wood : windowGlass(kit, Math.floor(random() * WINDOWS)), 0, (low + high) / 2, wide, high - low, 0.03, 0.01, !door);
        if (simple) continue;
        for (const s of [-1, 1]) put(trim, s * (wide / 2 + 0.05), (low + high) / 2, 0.1, high - low + 0.2, 0.1, 0.05);
        put(trim, 0, high + 0.05, wide, 0.1, 0.1, 0.05);
        put(trim, 0, low - 0.04, wide + 0.3, 0.08, 0.2, 0.08);
        if (!door) put(black, 0, (low + high) / 2, 0.05, high - low, 0.05, 0.02);
        if (!balcony) continue;
        put(trim, 0, 0, 2.7, 0.16, 1.2, 0.6);
        put(kit.glass(), 0, 0.6, 2.7, 0.9, 0.02, 1.17);
        put(kit.steel(), 0, 1.08, 2.7, 0.05, 0.06, 1.17);
        for (const s of [-1, 1]) put(kit.steel(), s * 1.33, 0.57, 0.04, 1, 1.15, 0.6);
      }
    }
  }
  return boxes.build();
}

/** The side of the home with the main door, as a direction. A flat has its door inside, so there it is the lower side of the plan. */
export function frontOf(home: Home, { storeys }: Building) {
  const c = homeCentre(storeys[0].level), door = home.kind === "flat" ? null : storeys[0].level.openings.find((o) => o.main);
  if (!door) return { x: 0, z: 1, door: 0 };
  const x = door.x - c.x, z = door.y - c.y;
  const [best] = [{ x: 0, z: 1, far: c.d / 2 - z, door: x }, { x: 0, z: -1, far: c.d / 2 + z, door: -x }, { x: 1, z: 0, far: c.w / 2 - x, door: -z }, { x: -1, z: 0, far: c.w / 2 + x, door: z }].sort((a, b) => a.far - b.far);
  return best;
}

export function street(kit: Kit, home: Home, building: Building): Street {
  const group = new THREE.Group(), front = frontOf(home, building), c = homeCentre(building.storeys[0].level), y = building.bottom, random = sequence(4217);
  group.rotation.y = Math.atan2(front.x, front.z);
  const hw = (front.x ? c.d : c.w) / 2, hd = (front.x ? c.w : c.d) / 2, floors = building.storeys.length, flat = home.kind === "flat";
  const boxes = new Boxes(), pave = paving(kit), tar = asphalt(kit), kerb = kit.concrete(), plaster = kit.surface("plaster", 0.9, kit.c.wall), stone = kit.surface("travertine", 0.7);
  const paint = kit.paint(OPEN_AIR.line, 0.8), black = kit.black();
  const gate = hd + FRONT, road = gate + WALK + 0.4, across = road + ROAD, wide = hw + SIDE, back = -(hd + BACK), far = wide + REACH, long = far * 2 + 60;
  const things: THREE.Object3D[] = [];
  const place = (thing: THREE.Object3D, x: number, up: number, z: number, turn = 0) => {
    thing.position.set(x, up, z);
    thing.rotation.y = turn;
    group.add(thing);
    return thing;
  };

  // The road, and a place to walk on each side of it.
  boxes.add(tar, 0, y + 0.01, road + ROAD / 2, long, 0.06, ROAD);
  for (let x = -far; x <= far; x += 5) boxes.add(paint, x, y + 0.042, road + ROAD / 2, 2.2, 0.01, 0.13);
  for (const [z, edge] of [[gate + WALK / 2 + 0.2, road - 0.08], [across + WALK / 2, across + 0.08]]) {
    boxes.add(pave, 0, y + 0.06, z, long, 0.14, WALK);
    boxes.add(kerb, 0, y + 0.07, edge, long, 0.18, 0.18);
  }

  // The garden: a path to the door, a place for the car, and a low wall.
  const drive = front.door > 0 ? -hw + 1.4 : hw - 1.4, path = flat ? 0 : front.door;
  boxes.add(pave, drive, y + 0.02, hd + FRONT / 2 + 0.2, 3.4, 0.08, FRONT + 0.6);
  boxes.add(stone, path, y + 0.02, hd + FRONT / 2 + 0.2, flat ? 3 : 1.6, 0.09, FRONT + 0.6);
  boxes.add(pave, 0, y + 0.015, 0, hw * 2 + 1.8, 0.06, hd * 2 + 1.8);
  const holes = [[drive - 1.7, drive + 1.7], [path - (flat ? 1.5 : 0.8), path + (flat ? 1.5 : 0.8)]].sort((a, b) => a[0] - b[0]);
  let from = -wide;
  for (const [start, end] of [...holes, [wide, wide]]) {
    const long = start - from, x = (from + start) / 2;
    if (long > 0.1) {
      boxes.add(plaster, x, y + 0.45, gate, long, 0.9, 0.18);
      boxes.add(stone, x, y + 0.94, gate, long + 0.08, 0.08, 0.28);
      for (const end of [from + 0.15, start - 0.15]) boxes.add(kit.surface("stoneWall", 0.92), end, y + 0.62, gate, 0.34, 1.24, 0.34);
    }
    from = Math.max(from, end);
  }
  for (const s of [-1, 1]) {
    boxes.add(plaster, s * wide, y + 0.6, (gate + back) / 2, 0.16, 1.2, gate - back);
    boxes.add(stone, s * wide, y + 1.23, (gate + back) / 2, 0.26, 0.06, gate - back);
  }
  boxes.add(plaster, 0, y + 0.6, back, wide * 2, 1.2, 0.16);

  // Lamps along the road.
  for (let x = -Math.floor(far / 18) * 18; x <= far; x += 18) for (const [z, s] of [[road - 0.45, 1], [across + 0.45, -1]]) {
    if (Math.abs(x) < wide + 9) continue;
    const at = x + (s > 0 ? 0 : 9);
    boxes.add(black, at, y + 2.6, z, 0.09, 5.2, 0.09);
    boxes.add(black, at, y + 5.2, z + s * 0.6, 0.07, 0.07, 1.3);
    boxes.add(streetLamp(kit), at, y + 5.13, z + s * 1.05, 0.2, 0.06, 0.5);
  }
  group.add(boxes.build());

  // The neighbours: next door, across the road, and the streets behind them.
  const about = (most: number) => Math.max(1, Math.round((flat ? Math.min(floors, 9) * 0.65 : 2) + (random() - 0.5) * most));
  const row = (first: number, sign: number, at: (deep: number) => number, side: number, simple = false) => {
    for (let x = first; Math.abs(x) < far;) {
      const w = 9 + random() * 6, d = 9 + random() * 4;
      const house = neighbour(kit, random, x + (sign * w) / 2, at(d), y, w, d, about(simple ? 5 : flat ? 5 : 2.4), side, simple);
      group.add(house);
      things.push(house);
      x += sign * (w + 2.8 + random() * 2.5);
    }
  };
  for (const s of [-1, 1]) {
    row(s * (wide + 1.6), s, (d) => hd - d / 2 + (random() - 0.5), 1);
    row(s * 1.5, s, (d) => across + WALK + 5 + d / 2, -1);
    row(s * 1.5, s, (d) => back - 5 - d / 2, 1);
    row(s * 4, s, (d) => back - 27 - d / 2, 1, true);
    row(s * 4, s, (d) => across + WALK + 27 + d / 2, -1, true);
  }

  // Trees and bushes.
  const shapes = treeShapes(), leaf = leaves(kit), trunk = bark(kit);
  const tree = (x: number, z: number, size = 0.85 + random() * 0.5) => {
    const shape = shapes[Math.floor(random() * shapes.length)], one = new THREE.Group();
    add(one, shape.wood, trunk);
    add(one, shape.crown, leaf);
    one.scale.setScalar(size);
    things.push(place(one, x, y, z, random() * 6));
  };
  for (const s of [-1, 1]) {
    tree(s * (wide - 1.5), s === Math.sign(drive) ? back + 1.8 : gate - 1.9, 0.75);
    tree(s * (hw - 1), back - 2.6, 1.1);
    for (let x = wide + 2.5; x < far; x += 8 + random() * 5) {
      tree(s * x, gate - 1.6 - random() * 2);
      tree(s * (x + 3), across + WALK + 1.9);
      tree(s * (x - wide), back - 2.5 - random(), 1 + random() * 0.4);
    }
  }
  bushShape ??= crown(sequence(77), [[new THREE.Vector3(0, 0.3, 0), 0.4], [new THREE.Vector3(0.35, 0.26, 0.1), 0.34], [new THREE.Vector3(-0.33, 0.24, -0.08), 0.32]], 34, 0.42);
  const spots: [number, number, number][] = [];
  const free = (x: number) => holes.every(([a, b]) => x < a - 0.6 || x > b + 0.6);
  for (let x = -wide + 0.7; x < wide - 0.5; x += 0.72) if (free(x)) spots.push([x, gate - 1, 0.95 + random() * 0.3]);
  for (let x = -hw + 0.4; x < hw; x += 1.05) if (free(x) && Math.abs(x - path) > 1.7) spots.push([x, hd + 1.15, 0.7 + random() * 0.35]);
  for (const s of [-1, 1]) for (let z = back + 0.8; z < gate - 1.4; z += 0.85) spots.push([s * (wide - 1), z, 0.95 + random() * 0.4]);
  const bushes = new THREE.InstancedMesh(bushShape, leaf, spots.length), at = new THREE.Object3D();
  spots.forEach(([x, z, size], i) => {
    at.position.set(x, y, z);
    at.rotation.y = random() * 6;
    at.scale.setScalar(size);
    at.updateMatrix();
    bushes.setMatrixAt(i, at.matrix);
  });
  bushes.castShadow = bushes.receiveShadow = true;
  group.add(bushes);

  place(car(kit, OPEN_AIR.cars[0]), drive, y + 0.06, hd + 3.6, -Math.PI / 2);
  [-16, 9, 27, -34].forEach((away, i) => {
    const near = i % 2 === 0, x = away + Math.sign(away) * hw;
    things.push(place(car(kit, OPEN_AIR.cars[(i + 1) % OPEN_AIR.cars.length]), x, y + 0.04, near ? road + 1.1 : across - 1.1, near ? 0 : Math.PI));
  });

  group.updateMatrixWorld(true);
  return { group, blockers: things.map((thing) => ({ thing, box: new THREE.Box3().setFromObject(thing).expandByScalar(0.3) })) };
}
