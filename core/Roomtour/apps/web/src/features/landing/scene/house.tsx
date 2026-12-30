import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { type Group, MathUtils } from "three";
import { HOUSE } from "../house-plan";
import { AT_DOOR, builtAt, OPEN, stage } from "../stage";
import { buildCanopies, buildDoor, buildLevel, buildMiddle, buildRoof, buildSite, type Batch, type Surface } from "./geometry";
import type { SceneMaterials } from "./materials";

const NO_SHADOW = new Set<Surface>(["glass", "lamp", "water", "marking", "far", "farLight", "asphalt"]);

function BatchMesh({ batch, materials }: { batch: Batch; materials: SceneMaterials }) {
  return Object.entries(batch).map(([surface, geometry]) => (
    <mesh
      key={surface}
      geometry={geometry}
      material={materials[surface as Surface]}
      castShadow={!NO_SHADOW.has(surface as Surface)}
      receiveShadow={surface !== "lamp" && surface !== "glass"}
    />
  ));
}

/** The part of the building time of each group, from 0 to 1. The walls come first and the roof last. */
const TIMES = { ground: [0, OPEN], middle: [OPEN, 0.54], canopies: [0.42, 0.68], upper: [0.52, 0.8], roof: [0.78, 1] } as const;
/** The left edge of the slabs. They are drawn from here to the right. */
const LEFT = -6.22;

/** Raises a part from height `base`. */
function rise(part: Group | null | undefined, amount: number, base: number) {
  if (!part) return;
  part.visible = amount > 0.002;
  part.scale.y = Math.max(amount, 0.002);
  part.position.y = base * (1 - part.scale.y);
}

/** Draws a slab from the left to the right. */
function extend(part: Group | null | undefined, amount: number) {
  if (!part) return;
  part.visible = amount > 0.002;
  part.scale.x = Math.max(amount, 0.002);
  part.position.x = LEFT * (1 - part.scale.x);
}

/** The one house of the page. Each part is its own group, so the scroll can build it from its floor plan. */
export function House({ materials, still }: { materials: SceneMaterials; still: boolean }) {
  const parts = useMemo(
    () => ({ door: buildDoor(), ground: buildLevel(0), middle: buildMiddle(), upper: buildLevel(1), roof: buildRoof(), canopies: buildCanopies(), site: buildSite() }),
    [],
  );
  const door = useRef<Group>(null);
  const groups = useRef<Record<string, Group | null>>({});
  const shadow = useRef(1);
  const { door: leaf, ...fixed } = parts;

  useFrame(({ gl }) => {
    const built = builtAt(stage.progress, still);
    stage.built = built;
    const part = (name: keyof typeof TIMES) => MathUtils.smoothstep(built, TIMES[name][0], TIMES[name][1]);
    const g = groups.current;
    rise(g.ground, part("ground"), 0);
    rise(door.current, part("ground"), 0);
    extend(g.middle, part("middle"));
    rise(g.canopies, part("canopies"), -0.3);
    rise(g.upper, part("upper"), HOUSE.storey);
    extend(g.roof, part("roof"));
    // The shadow grows with the walls.
    if (shadow.current !== built) {
      shadow.current = built;
      gl.shadowMap.needsUpdate = true;
    }
  });

  // The door opens while the visitor comes near.
  useFrame(() => {
    if (door.current) door.current.rotation.y = MathUtils.smoothstep(stage.progress, AT_DOOR - 0.03, AT_DOOR + 0.025) * 1.5;
  });

  return (
    <>
      {Object.entries(fixed).map(([name, batch]) => (
        <group
          key={name}
          name={name}
          ref={(group) => {
            groups.current[name] = group;
          }}
        >
          <BatchMesh batch={batch} materials={materials} />
        </group>
      ))}
      <group ref={door} name="door" position={[1.2, 0, 5.05]}>
        <BatchMesh batch={leaf} materials={materials} />
      </group>
    </>
  );
}
