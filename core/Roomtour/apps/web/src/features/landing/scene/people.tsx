/* eslint-disable react-hooks/immutability -- the figures are Three.js objects that change on each frame, outside React */
import { useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  type BufferGeometry, CapsuleGeometry, type Color, ConeGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group,
  LatheGeometry, Mesh, MeshStandardMaterial, SphereGeometry, Vector2, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { AT_DOOR, middle, stage } from "../stage";
import { mix, type Brand } from "./materials";

/** A place at a moment of the scroll. Two rows with the same place mean that the person stands there. */
type Point = { at: number; x: number; z: number };
type Look = { skin: Color; hair: Color; top: Color; bottom: Color; shoes: Color; longHair?: boolean; dress?: boolean };
type Plan = {
  look: Look;
  height: number;
  route: Point[];
  /** Where a person looks while they stand, in degrees. 0 is the street. */
  face: number;
  /** Height of the floor, when the person is not on the ground. */
  floor?: number;
  sits?: boolean;
  umbrella?: boolean;
};

const paint = (geometry: BufferGeometry, color: Color) => {
  const { count } = geometry.attributes.position;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return geometry;
};
const limb = (radius: number, length: number, color: Color, y: number, x = 0, z = 0) =>
  paint(new CapsuleGeometry(radius, length, 4, 10).translate(x, y, z), color);

const HIP = 0.9;
const KNEE = 0.43;

/** One figure, 1.75 m high, that looks to +z. The legs and arms are separate, so it can walk. */
function figure(look: Look, material: MeshStandardMaterial) {
  const root = new Group();
  const mesh = (parts: BufferGeometry[]) => {
    const m = new Mesh(mergeGeometries(parts), material);
    m.castShadow = true;
    return m;
  };
  const profile = (points: [number, number][], color: Color) =>
    paint(new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), 18).scale(1, 1, 0.64), color);

  const body = [
    profile([[0, 0.84], [0.15, 0.86], [0.172, 0.93], [0.15, 1.08], [0.165, 1.24], [0.185, 1.37], [0.15, 1.45], [0.06, 1.49], [0, 1.5]], look.top),
    limb(0.047, 0.08, look.skin, 1.52),
    paint(new SphereGeometry(0.105, 18, 14).scale(0.86, 1.14, 0.98).translate(0, 1.645, 0.01), look.skin),
    paint(new SphereGeometry(0.113, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.9, 1.1, 1.02).rotateX(-0.42).translate(0, 1.665, -0.008), look.hair),
  ];
  if (look.longHair) body.push(paint(new CapsuleGeometry(0.075, 0.17, 4, 10).scale(1.15, 1, 0.6).translate(0, 1.55, -0.075), look.hair));
  if (look.dress) body.push(profile([[0.15, 1.02], [0.18, 0.88], [0.23, 0.62], [0.26, 0.46]], look.top));
  root.add(mesh(body));

  const pair = (side: number) => {
    const arm = new Group();
    arm.position.set(side * 0.2, 1.4, 0);
    arm.rotation.z = side * 0.09;
    const elbow = -0.29;
    arm.add(mesh([
      paint(new SphereGeometry(0.062, 10, 8), look.top),
      limb(0.047, 0.22, look.top, -0.14),
      limb(0.036, 0.2, look.skin, elbow - 0.11, 0, 0.035).rotateX(-0.12),
      paint(new SphereGeometry(0.043, 8, 8).scale(0.7, 1.3, 1).translate(0, elbow - 0.27, 0.09), look.skin),
    ]));
    const thigh = new Group();
    thigh.position.set(side * 0.085, HIP, 0);
    thigh.add(mesh([limb(0.078, 0.3, look.dress ? look.skin : look.bottom, -KNEE / 2)]));
    const shin = new Group();
    shin.position.y = -KNEE;
    shin.add(mesh([
      limb(0.052, 0.32, look.dress ? look.skin : look.bottom, -0.19),
      paint(new CapsuleGeometry(0.045, 0.14, 4, 8).rotateX(Math.PI / 2).translate(0, -0.425, 0.05), look.shoes),
    ]));
    thigh.add(shin);
    root.add(arm, thigh);
    return { arm, thigh, shin };
  };
  return { root, left: pair(-1), right: pair(1) };
}

function umbrella(cloth: Color, pole: Color) {
  return mergeGeometries([
    paint(new ConeGeometry(0.62, 0.26, 10, 1, true).translate(0.16, 2.12, 0.1), cloth),
    paint(new CylinderGeometry(0.01, 0.01, 1.1, 6).translate(0.16, 1.66, 0.1), pole),
  ]);
}

function plans(b: Brand): Plan[] {
  const dark = mix(b.charcoal, b.night, 0.5);
  const brown = mix(b.taupe, b.charcoal, 0.75);
  const skin = [mix(b.taupe, b.lamp, 0.4), mix(mix(b.taupe, b.lamp, 0.35), b.charcoal, 0.35), mix(b.sand, b.lamp, 0.35)];
  const evening = middle(5) + 0.015;
  return [
    // A couple walks to the street and comes back. They have umbrellas in the rain, and leave the path free for the camera.
    {
      look: { skin: skin[0], hair: dark, top: b["off-white"], bottom: mix(b.dusk, b.charcoal, 0.6), shoes: brown },
      height: 1.78, face: 0, umbrella: true,
      route: [{ at: 0, x: 1.45, z: 10.5 }, { at: middle(4), x: 1.45, z: 17.5 }, { at: middle(6), x: 1.45, z: 11 }, { at: middle(7), x: 1.45, z: 9.2 }, { at: AT_DOOR - 0.03, x: 4.9, z: 10.2 }],
    },
    {
      look: { skin: skin[2], hair: brown, top: b.sunset, bottom: b.sand, shoes: b.sand, longHair: true, dress: true },
      height: 1.66, face: 0, umbrella: true,
      route: [{ at: 0, x: 2.2, z: 10.2 }, { at: middle(4), x: 2.2, z: 17.2 }, { at: middle(6), x: 2.2, z: 10.7 }, { at: middle(7), x: 2.25, z: 8.9 }, { at: AT_DOOR - 0.03, x: 5.6, z: 9.7 }],
    },
    // A parent and a child on the lawn. They go under the balcony before the rain.
    {
      look: { skin: skin[1], hair: dark, top: b.olive, bottom: b.sand, shoes: dark },
      height: 1.76, face: 100,
      route: [{ at: 0, x: 4.0, z: 9.4 }, { at: middle(4), x: 4.0, z: 9.4 }, { at: evening, x: 2.9, z: 7.4 }, { at: middle(6), x: -1.4, z: 6.3 }, { at: middle(7), x: -1.4, z: 6.3 }, { at: AT_DOOR - 0.03, x: -4.9, z: 6.2 }],
    },
    {
      look: { skin: skin[1], hair: dark, top: b.lamp, bottom: mix(b.dusk, b.charcoal, 0.45), shoes: b["off-white"] },
      height: 1.18, face: -80,
      route: [{ at: 0, x: 5.4, z: 9.8 }, { at: middle(2), x: 5.2, z: 11.6 }, { at: middle(4), x: 5.3, z: 9.2 }, { at: evening, x: 2.6, z: 8.1 }, { at: middle(6), x: -0.7, z: 6.4 }, { at: middle(7), x: -0.7, z: 6.4 }, { at: AT_DOOR - 0.03, x: -4.2, z: 6.4 }],
    },
    // Somebody comes up the driveway and stands beside the car.
    {
      look: { skin: skin[2], hair: brown, top: mix(b.charcoal, b.dusk, 0.35), bottom: dark, shoes: brown },
      height: 1.8, face: -60,
      route: [{ at: 0, x: 7.5, z: 5.2 }, { at: middle(3), x: 8.4, z: 14 }, { at: middle(5), x: 8, z: 5.2 }, { at: middle(7), x: 7.2, z: 2.4 }],
    },
    // One at the pool, one on the balcony, and one in the chair under the terrace roof.
    {
      look: { skin: skin[0], hair: dark, top: b.sand, bottom: b.sand, shoes: skin[0], longHair: true, dress: true },
      height: 1.68, face: -35,
      route: [{ at: 0, x: -5.2, z: 6.7 }, { at: middle(2), x: -7.4, z: 6.4 }, { at: middle(5), x: -7.4, z: 6.4 }, { at: middle(6), x: -3.6, z: 6.2 }, { at: middle(7), x: -3.6, z: 6.2 }, { at: AT_DOOR - 0.03, x: -6.6, z: 6.4 }],
    },
    {
      look: { skin: skin[1], hair: dark, top: mix(b.dusk, b.haze, 0.3), bottom: b.charcoal, shoes: dark },
      height: 1.77, face: 25, floor: 3.33, route: [{ at: 0, x: -2.3, z: 6.35 }],
    },
    {
      look: { skin: skin[2], hair: mix(b.stone, b.dusk, 0.4), top: mix(b.olive, b.charcoal, 0.3), bottom: b.stone, shoes: brown },
      height: 1.75, face: -50, sits: true, route: [{ at: 0, x: -9.2, z: 2.6 }],
    },
  ];
}

/** Height of the ground under a person: terrace, front step, paving or lawn. */
function ground(x: number, z: number) {
  if (z < 7.2 && x < 3.2) return -0.02;
  if (z < 7.7 && x < 3.1) return -0.16;
  return (x > 6.4 && x < 11.6) || (x > 0.9 && x < 2.8) || z > 21.9 ? -0.25 : -0.3;
}

/** People outside the house. They walk while the visitor scrolls, and stand still when the scroll stops. */
export function People({ brand }: { brand: Brand }) {
  const gl = useThree((s) => s.gl);

  const kit = useMemo(() => {
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: DoubleSide });
    const all = new Group();
    const people = plans(brand).map((plan) => {
      const body = figure(plan.look, material);
      body.root.scale.setScalar(plan.height / 1.77);
      let cover: Mesh | null = null;
      if (plan.umbrella) {
        cover = new Mesh(umbrella(plan.look.top === brand["off-white"] ? brand.olive : brand.sand, brand.charcoal), material);
        body.root.add(cover);
      }
      all.add(body.root);
      return { ...body, plan, cover };
    });

    // The chair under the terrace roof.
    const cloth = brand.sand;
    const chair = new Mesh(
      mergeGeometries([
        limb(0.05, 0.5, cloth, 0).scale(5.4, 0.9, 1).rotateX(Math.PI / 2).translate(0, 0.38, 0.05),
        limb(0.05, 0.6, cloth, 0).scale(5.4, 1, 1).rotateX(-0.28).translate(0, 0.72, -0.34),
        ...[-0.27, 0.27].flatMap((x) => [-0.28, 0.3].map((z) => paint(new CylinderGeometry(0.018, 0.018, 0.38, 6).translate(x, 0.19, z), brand.charcoal))),
      ]),
      material,
    );
    chair.position.set(-9.2, -0.03, 2.6);
    chair.rotation.y = (-50 * Math.PI) / 180;
    chair.castShadow = true;
    const ball = new Mesh(paint(new SphereGeometry(0.13, 18, 14), brand["off-white"]), material);
    ball.castShadow = true;
    all.add(chair, ball);
    return { all, people, ball, seen: new Vector3(99, 0, 0) };
  }, [brand]);

  useFrame(() => {
    const p = stage.progress;
    for (const { root, left, right, plan, cover } of kit.people) {
      // Nobody stands on a balcony that is not built yet.
      if (plan.floor) root.visible = stage.built > 0.95;
      const { route } = plan;
      const next = route.findIndex((point) => p < point.at);
      const i = next === -1 ? route.length - 1 : Math.max(0, next - 1);
      const [a, b] = [route[i], route[Math.min(i + 1, route.length - 1)]];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const t = b.at > a.at ? (p - a.at) / (b.at - a.at) : 0;
      const [x, z] = [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t];

      // The step follows the distance, so the feet do not slide.
      const gone = length * t;
      const go = length < 0.1 ? 0 : Math.min(1, gone / 0.35, (length - gone) / 0.35);
      const phase = (gone / (plan.height * 0.42)) * Math.PI;
      root.position.set(x, plan.floor ?? ground(x, z), z);
      const stand = (plan.face * Math.PI) / 180;
      const way = Math.atan2(b.x - a.x, b.z - a.z);
      const turn = Math.atan2(Math.sin(way - stand), Math.cos(way - stand));
      root.rotation.y = stand + turn * go;

      [left, right].forEach(({ arm, thigh, shin }, side) => {
        const s = Math.sin(phase + side * Math.PI);
        const lift = Math.max(0, Math.cos(phase + side * Math.PI));
        thigh.rotation.x = plan.sits ? -1.42 : -s * 0.46 * go;
        shin.rotation.x = plan.sits ? 1.3 : (0.06 + lift * 0.75) * go;
        arm.rotation.x = plan.sits ? -0.55 : s * 0.38 * go;
      });
      if (plan.sits) root.position.y -= 0.4;
      if (cover) {
        cover.visible = stage.sky.rain > 0.2;
        if (cover.visible) right.arm.rotation.x = -1.1;
      }
    }

    // The ball rolls between the parent and the child.
    const roll = Math.sin(p * 60);
    kit.ball.position.set(4.7 + roll * 0.45, -0.17, 10.1 + roll * 0.2);
    kit.ball.rotation.z = -roll * 3.4;

    const walker = kit.people[0].root.position;
    if (kit.seen.distanceToSquared(walker) > 0.01) {
      kit.seen.copy(walker);
      gl.shadowMap.needsUpdate = true;
    }
  });

  return <primitive object={kit.all} />;
}
