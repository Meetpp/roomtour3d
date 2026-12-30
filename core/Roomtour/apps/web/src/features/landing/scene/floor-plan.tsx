import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CanvasTexture, type Mesh, type MeshStandardMaterial, SRGBColorSpace } from "three";
import { HOUSE, LEVELS, type PlanOpening } from "../house-plan";
import { OPEN, stage } from "../stage";
import type { Brand } from "./materials";

/** Paper around the drawing, in metres, and pixels for one metre. */
const MARGIN = 0.7;
const SCALE = 220;
const WIDTH = HOUSE.width + MARGIN * 2;
const DEPTH = HOUSE.depth + MARGIN * 2;

/** True when the opening lies in a wall that runs from left to right. */
const isHorizontal = (o: PlanOpening) =>
  LEVELS[0].rooms.some((r) => (r.y === o.y || r.y + r.d === o.y) && o.x > r.x && o.x < r.x + r.w);

/** Draws the ground floor the way an architect prints it. The names and sizes come from the same data as the house. */
function draw(brand: Brand): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * SCALE;
  canvas.height = DEPTH * SCALE;
  const c = canvas.getContext("2d")!;
  const ink = `#${brand.charcoal.getHexString()}`;
  const paper = `#${brand["off-white"].getHexString()}`;
  c.fillStyle = paper;
  c.fillRect(0, 0, canvas.width, canvas.height);
  // From here on, one unit is one metre.
  c.scale(SCALE, SCALE);
  c.translate(MARGIN, MARGIN);
  c.strokeStyle = ink;

  const { rooms, openings } = LEVELS[0];
  c.lineWidth = 0.16;
  for (const r of rooms) c.strokeRect(r.x, r.y, r.w, r.d);

  for (const o of openings) {
    c.save();
    c.translate(o.x, o.y);
    if (!isHorizontal(o)) c.rotate(Math.PI / 2);
    const half = o.width / 2;
    c.fillStyle = paper;
    c.fillRect(-half, -0.1, o.width, 0.2);
    c.lineWidth = 0.03;
    if (o.kind === "window") {
      for (const y of [-0.07, 0, 0.07]) c.strokeRect(-half, y, o.width, 0);
    }
    if (o.kind === "door") {
      c.beginPath();
      c.moveTo(-half, 0);
      c.lineTo(-half, -o.width);
      c.arc(-half, 0, o.width, -Math.PI / 2, 0);
      c.stroke();
    }
    c.restore();
  }

  const font = getComputedStyle(document.body).fontFamily;
  c.textAlign = "center";
  for (const r of rooms) {
    // In a small room the text stands above the swing of the door.
    const [x, y] = [r.x + r.w / 2, r.y + r.d / 2 - (r.d < 3 ? 0.45 : 0)];
    if (r.id === "stairs") {
      c.lineWidth = 0.02;
      for (let s = 0.6; s < r.w - 0.3; s += 0.3) c.strokeRect(r.x + s, r.y + 0.1, 0, r.d - 0.2);
      continue;
    }
    const small = r.w < 2.5;
    c.fillStyle = ink;
    c.font = `500 ${r.w < 2 ? 0.25 : small ? 0.32 : 0.48}px ${font}`;
    c.fillText(r.name, x, y);
    if (r.w < 2) continue;
    c.font = `500 ${small ? 0.27 : 0.38}px ${font}`;
    c.fillText(`${r.w.toFixed(1)} × ${r.d.toFixed(1)} m`, x, y + (small ? 0.36 : 0.52));
  }

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
}

/** The printed plan on the ground. The walls of house.tsx rise from its lines, and then it fades. */
export function FloorPlan({ brand }: { brand: Brand }) {
  const invalidate = useThree((s) => s.invalidate);
  const gl = useThree((s) => s.gl);
  const map = useMemo(() => draw(brand), [brand]);
  useEffect(() => {
    // Now, and not in the middle of the first scroll.
    gl.initTexture(map);
    invalidate();
    return () => map.dispose();
  }, [map, gl, invalidate]);

  const sheet = useRef<Mesh>(null);
  useFrame(() => {
    if (!sheet.current) return;
    const shown = Math.min(1, Math.max(0, (OPEN - stage.built) / 0.1));
    sheet.current.visible = shown > 0;
    (sheet.current.material as MeshStandardMaterial).opacity = shown;
  });

  return (
    <mesh ref={sheet} position={[0, 0.045, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow visible={false}>
      <planeGeometry args={[WIDTH, DEPTH]} />
      <meshStandardMaterial map={map} roughness={1} transparent />
    </mesh>
  );
}
