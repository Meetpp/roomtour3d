import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { BufferGeometry, Float32BufferAttribute, Color, CylinderGeometry, type InstancedMesh, Object3D, PlaneGeometry, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HOUSE } from "../house-plan";
import { stage } from "../stage";
import { PLANTS } from "./furniture";
import type { SceneMaterials } from "./materials";
import { hash } from "./textures";

const GROUND = -0.3;

/** x, z, height, crown radius. The tall ones stand outside the ring that the camera follows. */
const TREES: [number, number, number, number][] = [
  [-29, 6, 9, 3.3], [-29, -5, 9.6, 3.5], [-26, -15, 9, 3.3], [-20, -23, 10, 3.6], [-12, -28, 10.4, 3.7],
  [-3, -30, 9.6, 3.5], [6, -29, 10.2, 3.7], [16, -26, 9.4, 3.4], [24, -17, 9, 3.4],
  [-13.5, -8.5, 4.8, 1.7], [6, -11, 6.2, 2.2], [13, -9, 8.6, 3], [15.5, 0, 6.6, 2.4], [20, 9.5, 5.6, 2],
  [26, 8, 7.6, 2.8], [44, 10, 8.4, 3.1], [-31, 20, 8, 3], [-46, 12, 8, 3],
  [-20, 35, 7.6, 2.9], [4, 36, 7, 2.7], [28, 35, 8, 3],
];

/** Hedges: x0, x1, z0, z1, height. */
const HEDGES: [number, number, number, number, number][] = [
  [-19, 0, 20.1, 20.9, 1], [12.2, 19, 20.1, 20.9, 1], [-19.4, -18.6, -15, 20, 1.5], [18.6, 19.4, -15, 20, 1.5],
  [-19, 19, -15.6, -14.8, 1.7], [3.4, 5.9, 5.8, 6.4, 0.5], [-0.2, 0.3, 12.5, 19.6, 0.45],
];

function trunks(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const up = new Vector3(0, 1, 0);
  const limb = (from: Vector3, to: Vector3, r0: number, r1: number) => {
    const line = to.clone().sub(from);
    const g = new CylinderGeometry(r1, r0, line.length(), 7);
    g.applyQuaternion(new Quaternion().setFromUnitVectors(up, line.clone().normalize()));
    g.translate(...from.clone().add(to).divideScalar(2).toArray());
    parts.push(g);
  };
  TREES.forEach(([x, z, h, r], n) => {
    const fork = new Vector3(x + (hash(n, 1) - 0.5) * 0.4, GROUND + h * 0.42, z + (hash(n, 2) - 0.5) * 0.4);
    limb(new Vector3(x, GROUND - 0.1, z), fork, h * 0.024, h * 0.017);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + hash(n, 3);
      limb(fork, new Vector3(x + Math.cos(a) * r * 0.55, GROUND + h * (0.66 + hash(n, i) * 0.16), z + Math.sin(a) * r * 0.55), h * 0.013, h * 0.004);
    }
  });
  return mergeGeometries(parts);
}

/** Leaves of one plant inside the house. */
const PLANT_LEAVES = 90;

type Leaf = { position: Vector3; normal: Vector3; size: number; shade: number };

function foliage(): Leaf[] {
  const out: Leaf[] = [];
  TREES.forEach(([x, z, h, r], n) => {
    // Several round clumps make a crown with gaps in it. One ball looks like a toy.
    const clumps = Array.from({ length: 11 }, (_, i) => {
      const a = (i / 7) * Math.PI * 2 + hash(n, 9);
      const top = i > 6;
      const out = i === 10 ? 0 : r * (top ? 0.34 : 0.58);
      return new Vector3(x + Math.cos(a) * out, GROUND + h * (i === 10 ? 0.9 : (top ? 0.8 : 0.6) + hash(n, i + 20) * 0.1), z + Math.sin(a) * out);
    });
    // A tree far away gets fewer and larger leaves. It looks the same from here.
    const far = Math.hypot(x, z) > 24;
    const perClump = far ? 80 : 190;
    clumps.forEach((centre, c) => {
      const size = r * (0.46 + hash(n, c + 40) * 0.16);
      for (let i = 0; i < perClump; i++) {
        const seed = n * 1000 + c * 100 + i;
        const y = hash(seed, 1) * 2 - 1;
        const a = hash(seed, 2) * Math.PI * 2;
        const flat = Math.sqrt(1 - y * y);
        const normal = new Vector3(Math.cos(a) * flat, y, Math.sin(a) * flat);
        const depth = 0.55 + 0.45 * Math.sqrt(hash(seed, 3));
        out.push({
          position: centre.clone().addScaledVector(normal, size * depth).setY(centre.y + normal.y * size * depth * 0.8),
          normal,
          size: (far ? 0.6 : 0.36) + hash(seed, 4) * (far ? 0.5 : 0.34),
          // Leaves below and inside get less light.
          shade: 0.55 + 0.4 * (y * 0.5 + 0.5) + 0.35 * (depth - 0.55) + (hash(seed, 5) - 0.5) * 0.25,
        });
      }
    });
  });
  HEDGES.forEach(([x0, x1, z0, z1, h], n) => {
    const count = Math.round((x1 - x0 + z1 - z0) * (22 + h * 22));
    for (let i = 0; i < count; i++) {
      const seed = 90000 + n * 3000 + i;
      const y = Math.sqrt(hash(seed, 1));
      const [u, v] = [hash(seed, 2), hash(seed, 3)];
      out.push({
        position: new Vector3(x0 + (x1 - x0) * u, GROUND + y * h, z0 + (z1 - z0) * v),
        normal: new Vector3((u - 0.5) * (x1 - x0 < 2 ? 2 : 0.4), 0.4 + y * 0.6, (v - 0.5) * (z1 - z0 < 2 ? 2 : 0.4)).normalize(),
        size: 0.4 + hash(seed, 4) * 0.2,
        shade: 0.35 + y * 0.5,
      });
    }
  });
  // These come last, one floor after the other, so the house can show them when the floor is built.
  PLANTS.forEach(([x, z, floor], n) => {
    for (let i = 0; i < PLANT_LEAVES; i++) {
      const seed = 200000 + n * 100 + i;
      const y = hash(seed, 1) * 2 - 1;
      const a = hash(seed, 2) * Math.PI * 2;
      const flat = Math.sqrt(1 - y * y);
      const normal = new Vector3(Math.cos(a) * flat, y, Math.sin(a) * flat);
      out.push({
        position: new Vector3(x, floor * HOUSE.storey + 1.05, z).add(normal.clone().multiply(new Vector3(0.24, 0.36, 0.24))),
        normal,
        size: 0.2 + hash(seed, 4) * 0.1,
        shade: 0.7 + 0.3 * y,
      });
    }
  });
  return out;
}

/** True where the garden has a path, a pool or a building, so no grass grows there. */
function built(x: number, z: number): boolean {
  if (x > -11.6 && x < 6.5 && z > -5.5 && z < 7.4) return true;
  if (x > 6.2 && x < 11.8 && z > -3.4) return true;
  if (x > 0.8 && x < 2.9 && z > 7) return true;
  return x > -11.5 && x < -0.1 && z > 7.7 && z < 12.3;
}

function tuft(): BufferGeometry {
  const g = new BufferGeometry();
  const points: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, z, lean] = [(hash(i, 1) - 0.5) * 0.16, (hash(i, 2) - 0.5) * 0.16, (hash(i, 3) - 0.5) * 0.12];
    points.push(x - 0.012, 0, z, x + 0.012, 0, z, x + lean, 0.13 + hash(i, 4) * 0.08, z + lean);
  }
  g.setAttribute("position", new Float32BufferAttribute(points, 3));
  // Blades take the light of the ground, so the lawn has no dark specks.
  g.setAttribute("normal", new Float32BufferAttribute(points.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}

export function Garden({ materials, light }: { materials: SceneMaterials; light: boolean }) {
  const leaves = useRef<InstancedMesh>(null);
  const grass = useRef<InstancedMesh>(null);

  const data = useMemo(() => {
    const blades: [number, number, number][] = [];
    const wanted = light ? 9000 : 38000;
    for (let i = 0; blades.length < wanted; i++) {
      const [x, z] = [(hash(i, 5) - 0.5) * 37, -14 + hash(i, 6) * 35];
      if (!built(x, z)) blades.push([x, z, hash(i, 7)]);
    }
    return { trunk: trunks(), foliage: foliage(), card: new PlaneGeometry(1, 1), blades, tuft: tuft() };
  }, [light]);

  useLayoutEffect(() => {
    const dummy = new Object3D();
    const tone = new Color();
    data.foliage.forEach((leaf, i) => {
      dummy.position.copy(leaf.position);
      dummy.lookAt(leaf.position.clone().add(leaf.normal));
      dummy.rotateX((hash(i, 11) - 0.5) * 1.3);
      dummy.rotateY((hash(i, 12) - 0.5) * 1.3);
      dummy.rotateZ(hash(i, 13) * Math.PI);
      dummy.scale.setScalar(leaf.size);
      dummy.updateMatrix();
      leaves.current?.setMatrixAt(i, dummy.matrix);
      leaves.current?.setColorAt(i, tone.setScalar(leaf.shade));
    });
    data.blades.forEach(([x, z, r], i) => {
      dummy.position.set(x, GROUND, z);
      dummy.rotation.set(0, r * Math.PI * 2, 0);
      dummy.scale.setScalar(0.4 + r * 0.45);
      dummy.updateMatrix();
      grass.current?.setMatrixAt(i, dummy.matrix);
      grass.current?.setColorAt(i, tone.setScalar(0.65 + hash(i, 14) * 0.5));
    });
    for (const mesh of [leaves.current, grass.current]) {
      if (!mesh) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }, [data]);

  useFrame(() => {
    if (!leaves.current) return;
    const waiting = PLANTS.filter(([, , floor]) => stage.built < (floor === 0 ? 0.32 : 0.74)).length;
    leaves.current.count = data.foliage.length - waiting * PLANT_LEAVES;
  });

  return (
    <group name="garden">
      <mesh rotation-x={-Math.PI / 2} position-y={GROUND - 0.03} material={materials.lawn} receiveShadow>
        <planeGeometry args={[240, 240]} onUpdate={(g) => {
          // Metres, like the boxes. Done once.
          if (g.userData.metres) return;
          g.userData.metres = true;
          const uv = g.attributes.uv;
          for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 240, uv.getY(i) * 240);
        }} />
      </mesh>
      <mesh geometry={data.trunk} material={materials.bark} castShadow />
      <instancedMesh ref={leaves} args={[data.card, materials.leaf, data.foliage.length]} castShadow receiveShadow />
      <instancedMesh key={data.blades.length} ref={grass} args={[data.tuft, materials.grass, data.blades.length]} receiveShadow />
    </group>
  );
}
