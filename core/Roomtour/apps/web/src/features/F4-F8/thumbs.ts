import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { styleSize, type ItemType, type Style } from "./fit.ts";
import { buildItem } from "./furniture.ts";
import { add, assetsReady, clear, Kit, onAssets } from "./kit.ts";
import { FABRICS, LOOKS, type LookId, type WallArt, type WallDesign } from "./looks.ts";
import type { Finish, Palette } from "./materials.ts";
import { buildWall } from "./room-design.ts";

// Small pictures of the real 3D models, so the picture and the room always show the same thing.

export type Picture =
  | { kind: "item"; type: ItemType; style?: Style; fabric?: string }
  | { kind: "wall"; design: WallDesign; colour: string }
  | { kind: "art"; art: WallArt; colour: string }
  | { kind: "floor"; finish: Finish }
  | { kind: "look"; look: LookId };

const done = new Map<string, Promise<string>>();
let last: Promise<unknown> = Promise.resolve();
let stage: { renderer: THREE.WebGLRenderer; env: THREE.Texture; kit: Kit; colours: Palette } | null = null;
let closing: ReturnType<typeof setTimeout> | undefined;

/** The picture as a data address. Pictures are drawn one after the other, and each one only one time. */
export function drawPicture(p: Picture, colours: Palette): Promise<string> {
  const key = JSON.stringify(p);
  let picture = done.get(key);
  if (!picture) {
    picture = last.then(() => draw(p, colours));
    last = picture.catch(() => {});
    done.set(key, picture);
  }
  return picture;
}

async function draw(p: Picture, colours: Palette): Promise<string> {
  clearTimeout(closing);
  if (!stage) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(360, 270, false);
    renderer.shadowMap.enabled = true;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.1;
    const pmrem = new THREE.PMREMGenerator(renderer);
    stage = { renderer, env: pmrem.fromScene(new RoomEnvironment(), 0.03).texture, kit: new Kit(colours), colours };
    pmrem.dispose();
  }
  const { renderer, env, kit } = stage;
  let scene = compose(kit, p);
  if (!assetsReady()) {
    await new Promise<void>((resolve) => {
      const stop = onAssets(() => { if (assetsReady()) finish(); });
      // With no answer, a plain picture is better than none.
      const limit = setTimeout(finish, 8000);
      function finish() { stop(); clearTimeout(limit); resolve(); }
    });
    clear(scene.scene);
    scene = compose(kit, p);
  }
  scene.scene.environment = env;
  renderer.render(scene.scene, scene.camera);
  const url = renderer.domElement.toDataURL("image/webp", 0.86);
  clear(scene.scene);
  // A browser allows only a few 3D views, so give this one back.
  closing = setTimeout(() => {
    kit.dispose();
    env.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    stage = null;
  }, 4000);
  // Let the page draw between two pictures.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return url;
}

function compose(kit: Kit, p: Picture) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 4 / 3, 0.1, 60);
  scene.background = new THREE.Color(kit.c.wall);
  scene.environmentIntensity = 0.4;
  const sun = new THREE.DirectionalLight(kit.c.daylight, 1.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, far: 20 });
  sun.position.set(-2.4, 4.5, 4);
  scene.add(sun, new THREE.HemisphereLight(kit.c.daylight, kit.c.wall, 0.45));
  const ground = (material: THREE.Material, w = 14, d = 14) => {
    const plane = new THREE.PlaneGeometry(w, d), uv = plane.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * d);
    add(scene, plane, material, 0, 0, 0, [-Math.PI / 2, 0, 0]).castShadow = false;
  };
  const see = (from: [number, number, number], to: [number, number, number]) => { camera.position.set(...from); camera.lookAt(...to); };

  if (p.kind === "item") {
    const size = styleSize(p.type, p.style);
    ground(kit.paint(kit.c.wall));
    scene.add(buildItem(kit, { type: p.type, ...size, style: p.style, fabric: p.fabric ?? FABRICS[0] }));
    const high = p.type === "tvUnit" ? 1.9 : size.h + (p.type === "sideTable" || p.type === "sideboard" ? 0.45 : 0), r = Math.hypot(size.w, high, size.d) * (p.type === "rug" ? 0.8 : 1);
    see([r * 0.9, high * 0.5 + r * 0.72, r * 1.75], [0, high * 0.46, 0]);
  } else if (p.kind === "floor") {
    ground(kit.floor(p.finish));
    see([0.5, 1.9, 2.6], [0, 0, 0]);
  } else if (p.kind === "look") {
    const look = LOOKS[p.look], w = 4.6;
    ground(kit.floor(look.finish));
    const wall = buildWall(kit, look.living, look.art, w, 2.7, [], look.wall);
    wall.position.set(-w / 2, 0, 0);
    const behind = new THREE.PlaneGeometry(9, 2.7);
    add(scene, behind, kit.paint(look.wall), 0, 1.35, -0.002);
    scene.add(wall);
    const put = (type: ItemType, x: number, z: number) => {
      const size = styleSize(type, look.styles[type]), item = buildItem(kit, { type, ...size, style: look.styles[type], fabric: look.fabric });
      item.position.set(x, 0, z + size.d / 2);
      scene.add(item);
    };
    put("sofa", 0, 0.1);
    put("rug", 0.3, 0.8);
    put("coffeeTable", 0.4, 1.4);
    see([0.7, 1.6, 6.4], [0, 1.12, 0]);
  } else {
    const w = 2.9;
    ground(kit.floor("wood"));
    add(scene, new THREE.PlaneGeometry(9, 2.7), kit.paint(p.colour), 0, 1.35, -0.002);
    const wall = buildWall(kit, p.kind === "wall" ? p.design : "plain", p.kind === "art" ? p.art : "none", w, 2.7, [], p.colour);
    wall.position.x = -w / 2;
    scene.add(wall);
    if (p.kind === "art") see([0.5, 1.6, 3.3], [0, 1.55, 0]);
    else see([1, 1.5, 5.3], [0, 1.28, 0]);
  }
  return { scene, camera };
}
