import { useMemo } from "react";
import {
  BoxGeometry, type BufferGeometry, CylinderGeometry, ExtrudeGeometry, type Material, MeshBasicMaterial, MeshStandardMaterial, Path, Shape,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type Brand, mix } from "./materials";

/** Where the car stands: in the middle of the carport, with its nose to the street. */
const PLACE: [number, number, number] = [9, -0.24, 0.7];
const AXLES = [-1.36, 1.36];
const WHEEL = 0.34;

type Point = [number, number];
/** Starts the outline of a part. */
const outline = (u: number, v: number) => {
  const shape = new Shape();
  shape.moveTo(u, v);
  return shape;
};

/** A shape from the side (length, height) that is pulled over the width of the car. */
function pull(shape: Shape, width: number, soft = 0, at = 0): BufferGeometry {
  const g = new ExtrudeGeometry(shape, {
    depth: width - soft * 2, bevelEnabled: soft > 0, bevelThickness: soft, bevelSize: soft * 0.6, bevelSegments: 3, curveSegments: 14,
  });
  g.translate(0, 0, soft - width / 2 + at);
  g.rotateY(-Math.PI / 2);
  // The cabin gets narrower to the top, and the car gets narrower at both ends.
  const { position } = g.attributes;
  for (let i = 0; i < position.count; i++) {
    const [y, z] = [position.getY(i), Math.abs(position.getZ(i))];
    const top = 1 - Math.max(0, y - 1) * 0.28;
    const end = 1 - Math.max(0, z - 1.5) ** 2 * 0.16;
    position.setX(i, position.getX(i) * top * end);
  }
  g.computeVertexNormals();
  return g;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z);
const disc = (radius: number, width: number, x: number, z: number) =>
  new CylinderGeometry(radius, radius, width, 28).toNonIndexed().rotateZ(Math.PI / 2).translate(x, WHEEL, z);

function build() {
  // The lower body, with an arch over each wheel.
  const body = outline(-2.1, 0.3);
  for (const axle of AXLES) {
    body.lineTo(axle - 0.42, 0.24);
    body.absarc(axle, WHEEL, 0.42, Math.PI, 0, true);
  }
  body.lineTo(2.1, 0.27);
  body.quadraticCurveTo(2.24, 0.45, 2.17, 0.72);
  body.quadraticCurveTo(2.05, 0.86, 1.1, 0.98);
  body.lineTo(-1.95, 1.02);
  body.quadraticCurveTo(-2.2, 0.95, -2.17, 0.6);
  body.closePath();

  const cabin = outline(1.12, 0.96);
  cabin.quadraticCurveTo(0.6, 1.36, 0.25, 1.46);
  cabin.quadraticCurveTo(-0.6, 1.56, -1.4, 1.44);
  cabin.lineTo(-1.98, 1.0);
  cabin.closePath();

  // One side of the cabin: the pillars, with a hole for each window.
  const side = cabin.clone();
  const window = (points: Point[]) => {
    const hole = new Path();
    points.forEach(([u, v], i) => (i ? hole.lineTo(u, v) : hole.moveTo(u, v)));
    hole.closePath();
    side.holes.push(hole);
  };
  window([[0.86, 1.05], [0.22, 1.4], [-0.38, 1.44], [-0.38, 1.05]]);
  window([[-0.47, 1.05], [-0.47, 1.44], [-1.2, 1.41], [-1.55, 1.05]]);

  const roof = outline(0.3, 1.45);
  roof.quadraticCurveTo(-0.6, 1.555, -1.45, 1.44);
  roof.lineTo(-1.5, 1.47);
  roof.quadraticCurveTo(-0.6, 1.6, 0.34, 1.48);
  roof.closePath();

  const sides = [-1, 1];
  const wheels = sides.flatMap((s) => AXLES.map((z) => [s, z] as const));
  return {
    paint: mergeGeometries([
      pull(body, 1.82, 0.08),
      pull(roof, 1.6, 0.02),
      ...sides.map((s) => pull(side, 0.03, 0, s * 0.79)),
      ...sides.map((s) => box(0.2, 0.12, 0.1, s * 0.96, 1.05, 0.72)),
    ]),
    glass: pull(cabin, 1.52, 0.02),
    dark: mergeGeometries([
      ...wheels.map(([s, z]) => disc(WHEEL, 0.22, s * 0.79, z)),
      // The inside of the arches, the floor, the air intake and the door gaps.
      box(1.56, 0.4, 3.9, 0, 0.42, 0),
      box(1.1, 0.13, 0.06, 0, 0.4, 2.235),
      ...sides.flatMap((s) => [0.62, -0.42, -1.2].map((z) => box(0.006, z === -1.2 ? 0.2 : 0.56, 0.012, s * 0.911, z === -1.2 ? 0.86 : 0.68, z))),
    ]),
    rim: mergeGeometries([
      ...wheels.map(([s, z]) => disc(0.06, 0.03, s * 0.905, z)),
      ...wheels.flatMap(([s, z]) =>
        Array.from({ length: 5 }, (_, i) =>
          new BoxGeometry(0.02, 0.2, 0.055).toNonIndexed().translate(0, 0.13, 0).rotateX((i / 5) * Math.PI * 2).translate(s * 0.905, WHEEL, z),
        ),
      ),
      ...wheels.map(([s, z]) => new CylinderGeometry(0.25, 0.25, 0.03, 28, 1, true).toNonIndexed().rotateZ(Math.PI / 2).translate(s * 0.9, WHEEL, z)),
      ...sides.flatMap((s) => [0.38, -0.62].map((z) => box(0.02, 0.025, 0.16, s * 0.912, 0.88, z - 0.62))),
      box(0.46, 0.1, 0.02, 0, 0.56, 2.265),
    ]),
    front: mergeGeometries(sides.map((s) => box(0.4, 0.06, 0.08, s * 0.56, 0.72, 2.195))),
    back: mergeGeometries([box(1.4, 0.05, 0.06, 0, 0.84, -2.2)]),
  };
}

/** The car of the sample home, under the carport roof. */
export function Car({ brand }: { brand: Brand }) {
  const parts = useMemo(() => {
    const shapes = build();
    const materials: Record<keyof typeof shapes, Material> = {
      paint: new MeshStandardMaterial({ color: mix(brand["off-white"], brand.stone, 0.35), roughness: 0.28, metalness: 0.25 }),
      glass: new MeshStandardMaterial({ color: mix(brand.night, brand.dusk, 0.12), roughness: 0.06, metalness: 0.5 }),
      dark: new MeshStandardMaterial({ color: mix(brand.night, brand.charcoal, 0.4), roughness: 0.85 }),
      rim: new MeshStandardMaterial({ color: brand.stone, roughness: 0.3, metalness: 0.5 }),
      front: new MeshBasicMaterial({ color: mix(brand["off-white"], brand.lamp, 0.15) }),
      back: new MeshStandardMaterial({ color: mix(brand.sunset, brand.charcoal, 0.3), roughness: 0.3 }),
    };
    return (Object.keys(shapes) as (keyof typeof shapes)[]).map((name) => ({ name, shape: shapes[name], material: materials[name] }));
  }, [brand]);

  return (
    <group name="car" position={PLACE}>
      {parts.map(({ name, shape, material }) => (
        <mesh key={name} geometry={shape} material={material} castShadow receiveShadow />
      ))}
    </group>
  );
}
