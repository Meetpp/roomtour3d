// The 3D part of the page "We will be back soon". It is plain Three.js with no React, because the
// page must work while the app is down. The house, its materials and its colours are the ones of the
// landing page. After a change here or there: npm run build:maintenance
import {
  ACESFilmicToneMapping, BackSide, BoxGeometry, Color, DirectionalLight, Fog, Group, HemisphereLight, InstancedMesh, MathUtils, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, PointLight, Scene,
  ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer,
} from "three";
import { HOUSE, LEVELS } from "../src/features/landing/house-plan";
import {
  type Batch, buildCanopies, buildDoor, buildLevel, buildMiddle, buildRoof, buildSite, type Surface,
} from "../src/features/landing/scene/geometry";
import { type Brand, makeMaterials, mix, readBrand, type SceneMaterials } from "../src/features/landing/scene/materials";
import { hash } from "../src/features/landing/scene/textures";

const GROUND = -0.3;
const NO_SHADOW = new Set<string>(["glass", "lamp", "water", "marking", "far", "farLight", "asphalt"]);
/** The left edge of the slabs. They are drawn from here to the right. */
const LEFT = -6.22;

/** One round in seconds: the plan, the building, the finished home, and back to the plan. */
const ROUND = { drawn: 2.6, built: 10.5, stay: 34, end: 38 };
/** When each part is built, from 0 to 1. The walls come first and the roof last. */
const TIMES = { ground: [0, 0.34], middle: [0.3, 0.5], canopies: [0.42, 0.66], upper: [0.5, 0.78], roof: [0.76, 0.95] } as const;

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uTop, uHorizon, uStar;
  varying vec3 vDirection;
  float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  void main() {
    vec3 d = normalize(vDirection);
    vec3 sky = mix(uHorizon, uTop, smoothstep(0.0, 0.5, d.y));
    vec3 p = d * 170.0;
    float star = step(0.9955, hash3(floor(p))) * smoothstep(0.42, 0.1, length(fract(p) - 0.5));
    sky += uStar * star * smoothstep(0.04, 0.25, d.y);
    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function meshes(batch: Batch, materials: SceneMaterials): Group {
  const group = new Group();
  for (const [surface, geometry] of Object.entries(batch)) {
    const mesh = new Mesh(geometry, materials[surface as Surface]);
    mesh.castShadow = !NO_SHADOW.has(surface);
    mesh.receiveShadow = surface !== "lamp" && surface !== "glass";
    group.add(mesh);
  }
  return group;
}

/** The floor plan as lines of light on the ground. The walls rise from them. */
function planLines(brand: Brand) {
  const material = new MeshBasicMaterial({ color: mix(brand.lamp, brand["off-white"], 0.55), transparent: true });
  const group = new Group();
  const box = new BoxGeometry(1, 0.03, 0.11);
  box.translate(0.5, 0, 0); // Grows from one end.
  const line = (x: number, y: number, length: number, down: boolean) => {
    const mesh = new Mesh(box, material);
    mesh.position.set(x - HOUSE.width / 2, 0.05, y - HOUSE.depth / 2);
    if (down) mesh.rotation.y = -Math.PI / 2;
    mesh.userData.length = length;
    group.add(mesh);
  };
  for (const { x, y, w, d } of LEVELS[0].rooms) {
    line(x, y, w, false);
    line(x, y, d, true);
  }
  line(0, HOUSE.depth, HOUSE.width, false);
  line(HOUSE.width, 0, HOUSE.depth, true);
  return { group, material };
}

/** x, z, height, crown radius. None stands between the visitor and the house. */
const TREES: [number, number, number, number][] = [
  [-13.5, -8.5, 5.4, 1.9], [-20, -14, 8.4, 3], [-9, -20, 9.4, 3.4], [4, -17, 8.6, 3.1], [13, -11, 8, 2.9], [22, -12, 8.8, 3.2], [17, 1, 6, 2.1], [-20, 1, 6.6, 2.4],
];

function trees(materials: SceneMaterials): Group {
  const group = new Group();
  const LEAVES = 700;
  const leaves = new InstancedMesh(new PlaneGeometry(1, 1), materials.leaf, TREES.length * LEAVES);
  const dummy = new Object3D();
  const tone = new Color();
  const trunk = new BoxGeometry(1, 1, 1);
  TREES.forEach(([x, z, h, r], n) => {
    const stem = new Mesh(trunk, materials.bark);
    stem.scale.set(h * 0.035, h * 0.7, h * 0.035);
    stem.position.set(x, GROUND + h * 0.35, z);
    stem.castShadow = true;
    group.add(stem);
    for (let i = 0; i < LEAVES; i++) {
      const seed = n * 1000 + i;
      const clump = i % 9;
      const around = (clump / 6) * Math.PI * 2 + n;
      const out = clump === 8 ? 0 : r * (clump > 5 ? 0.3 : 0.55);
      const up = hash(seed, 1) * 2 - 1;
      const a = hash(seed, 2) * Math.PI * 2;
      const flat = Math.sqrt(1 - up * up);
      const normal = new Vector3(Math.cos(a) * flat, up, Math.sin(a) * flat);
      dummy.position
        .set(x + Math.cos(around) * out, GROUND + h * (clump === 8 ? 0.9 : clump > 5 ? 0.8 : 0.62), z + Math.sin(around) * out)
        .addScaledVector(normal, r * 0.5 * (0.6 + 0.4 * hash(seed, 3)));
      dummy.lookAt(dummy.position.clone().add(normal));
      dummy.rotateX((hash(seed, 4) - 0.5) * 1.3);
      dummy.rotateZ(hash(seed, 5) * Math.PI);
      dummy.scale.setScalar(0.5 + hash(seed, 6) * 0.45);
      dummy.updateMatrix();
      leaves.setMatrixAt(n * LEAVES + i, dummy.matrix);
      leaves.setColorAt(n * LEAVES + i, tone.setScalar(0.65 + 0.35 * up + hash(seed, 7) * 0.2));
    }
  });
  leaves.castShadow = true;
  group.add(leaves);
  return group;
}

export type House = { setLights: (on: boolean) => void };

/** Draws the house in `canvas`. Throws when the browser has no WebGL: the page then keeps its picture. */
export function start(canvas: HTMLCanvasElement, onReady: () => void, onTap: () => void): House {
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const brand = readBrand();
  const materials = makeMaterials(brand);
  const scene = new Scene();
  const horizon = mix(mix(brand.dusk, brand.sunset, 0.16), brand.night, 0.58);
  scene.fog = new Fog(horizon, 34, 105);
  const sky = new Mesh(
    new SphereGeometry(200, 32, 20),
    new ShaderMaterial({
      vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: BackSide, depthWrite: false, fog: false,
      uniforms: { uTop: { value: mix(brand.night, brand.sky, 0.1) }, uHorizon: { value: horizon }, uStar: { value: brand["off-white"] } },
    }),
  );
  scene.add(sky);
  const mirror = new Scene();
  mirror.add(sky.clone());
  scene.environment = new PMREMGenerator(renderer).fromScene(mirror, 0, 0.1, 300).texture;
  scene.environmentIntensity = 0.7;

  const moon = new DirectionalLight(mix(brand.dusk, brand.haze, 0.5), 1.7);
  moon.position.set(-14, 26, 18);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.normalBias = 0.05;
  Object.assign(moon.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 80 });
  scene.add(moon, new HemisphereLight(mix(brand.dusk, brand["off-white"], 0.35), mix(brand.taupe, brand.charcoal, 0.5), 1.05));
  const lamps = [[-3.5, 2.6, 6.6, 16], [1.8, 2.5, 6.3, 12], [8.8, 2.4, 2.5, 16], [-2, 5.8, 6.2, 9]].map(([x, y, z, power]) => {
    const lamp = new PointLight(brand.lamp, 0, 10);
    lamp.position.set(x, y, z);
    lamp.userData.power = power;
    scene.add(lamp);
    return lamp;
  });

  const lawn = new Mesh(new PlaneGeometry(240, 240), materials.lawn);
  const uv = lawn.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 240, uv.getY(i) * 240); // Metres.
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.y = GROUND - 0.03;
  lawn.receiveShadow = true;
  scene.add(lawn, meshes(buildSite(), materials), trees(materials));

  const parts = {
    ground: meshes(buildLevel(0), materials), middle: meshes(buildMiddle(), materials), canopies: meshes(buildCanopies(), materials),
    upper: meshes(buildLevel(1), materials), roof: meshes(buildRoof(), materials),
  };
  const door = meshes(buildDoor(), materials);
  door.position.set(1.2, 0, 5.05);
  parts.ground.add(door);
  scene.add(...Object.values(parts));
  const plan = planLines(brand);
  scene.add(plan.group);

  const rise = (part: Group, amount: number, base: number) => {
    part.visible = amount > 0.002;
    part.scale.y = Math.max(amount, 0.002);
    part.position.y = base * (1 - part.scale.y);
  };
  const extend = (part: Group, amount: number) => {
    part.visible = amount > 0.002;
    part.scale.x = Math.max(amount, 0.002);
    part.position.x = LEFT * (1 - part.scale.x);
  };
  let shadowOf = -1;
  function build(amount: number) {
    const part = (name: keyof typeof TIMES) => MathUtils.smootherstep(amount, TIMES[name][0], TIMES[name][1]);
    rise(parts.ground, part("ground"), 0);
    extend(parts.middle, part("middle"));
    rise(parts.canopies, part("canopies"), GROUND);
    rise(parts.upper, part("upper"), HOUSE.storey);
    extend(parts.roof, part("roof"));
    if (shadowOf !== amount) {
      shadowOf = amount;
      renderer.shadowMap.needsUpdate = true;
    }
  }
  function drawPlan(amount: number, shown: number) {
    plan.group.visible = shown > 0.01 && amount > 0;
    plan.material.opacity = shown;
    const lines = plan.group.children;
    lines.forEach((line, i) => {
      const own = MathUtils.smoothstep(amount, (i / lines.length) * 0.6, (i / lines.length) * 0.6 + 0.4);
      line.visible = own > 0;
      line.scale.x = Math.max(own, 0.001) * line.userData.length;
    });
  }

  const lampOff = mix(brand.charcoal, brand.taupe, 0.5);
  const lampOn = mix(brand.lamp, brand["off-white"], 0.45);
  function light(amount: number) {
    for (const lamp of lamps) lamp.intensity = lamp.userData.power * amount;
    for (const material of Object.values(materials)) {
      if (material instanceof MeshStandardMaterial && material.userData.glow) material.emissiveIntensity = material.userData.glow * amount * 1.25;
    }
    (materials.lamp as MeshBasicMaterial).color.lerpColors(lampOff, lampOn, amount);
  }

  // On a wide screen the house stands at the right of the text, on a phone above it.
  const camera = new PerspectiveCamera(34, 1, 0.5, 420);
  let distance = 30;
  // Arabic reads from the right, so the text and the house change sides.
  const side = document.documentElement.dir === "rtl" ? 1 : -1;
  function resize() {
    const [w, h] = [innerWidth, innerHeight];
    const wide = w >= 900;
    renderer.setPixelRatio(Math.min(devicePixelRatio, wide ? 1.75 : 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // A phone looks wider from nearer, so the houses across the street stay behind the visitor.
    camera.fov = wide ? 34 : 52;
    // Far enough for the full house in the free part of the screen.
    distance = wide ? Math.max(34, 56 / camera.aspect) : Math.max(27, 15.6 / camera.aspect);
    if (wide) camera.setViewOffset(w, h, side * w * 0.19, -h * 0.02, w, h);
    else camera.setViewOffset(w, h, 0, h * 0.2, w, h);
    camera.updateProjectionMatrix();
  }
  resize();

  // A drag turns the house, and a tap switches its lights.
  let turn = 0;
  let wanted = 0;
  let from: { x: number; turn: number; moved: boolean } | null = null;
  canvas.addEventListener("pointerdown", (event) => {
    from = { x: event.clientX, turn: wanted, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!from) return;
    const moved = event.clientX - from.x;
    if (Math.abs(moved) > 6) from.moved = true;
    if (from.moved) wanted = MathUtils.clamp(from.turn - moved * 0.005, -1.1, 1.1);
    if (calm.matches) draw();
  });
  canvas.addEventListener("pointerup", () => {
    if (from && !from.moved) onTap();
    from = null;
  });
  canvas.addEventListener("pointercancel", () => {
    from = null;
  });

  let lightsOn = true;
  let lit = 0;
  let clock = 0;
  let last = 0;
  function draw(now?: number) {
    const delta = now === undefined ? 0 : Math.min((now - last) / 1000, 0.1);
    last = now ?? last;
    clock += delta;
    const still = calm.matches;
    const t = still ? ROUND.built + 1 : clock % ROUND.end;
    const up = MathUtils.clamp((t - ROUND.drawn) / (ROUND.built - ROUND.drawn), 0, 1);
    const back = MathUtils.clamp((t - ROUND.stay) / (ROUND.end - ROUND.stay), 0, 1);
    build(back > 0 ? 1 - Math.min(1, back / 0.85) : up);
    drawPlan(back > 0 ? 1 - MathUtils.smoothstep(back, 0.8, 1) : MathUtils.clamp(t / ROUND.drawn, 0, 1), back > 0 ? MathUtils.smoothstep(back, 0.45, 0.7) : 1 - MathUtils.smoothstep(up, 0.2, 0.4));

    const target = lightsOn && up >= 0.98 && back === 0 ? 1 : 0;
    lit = still ? target : lit + (target - lit) * (1 - Math.exp(-3.5 * delta));
    light(lit);

    turn = still ? wanted : turn + (wanted - turn) * (1 - Math.exp(-6 * delta));
    const angle = -0.42 + turn + (still ? 0 : Math.sin(clock * 0.1) * 0.3);
    camera.position.set(Math.sin(angle) * distance, 10.5 - (still ? 0 : Math.cos(clock * 0.13) * 1.2), Math.cos(angle) * distance);
    camera.lookAt(1.2, 2.4, 0);
    renderer.render(scene, camera);
  }

  addEventListener("resize", () => {
    resize();
    draw();
  });
  const run = () => {
    renderer.setAnimationLoop(calm.matches ? null : draw);
    draw();
  };
  calm.addEventListener("change", run);
  // A lost driver leaves a black box, so the picture comes back.
  canvas.addEventListener("webglcontextlost", () => {
    renderer.setAnimationLoop(null);
    document.documentElement.classList.remove("has-3d");
  });
  last = performance.now();
  run();
  onReady();

  return {
    setLights(on) {
      lightsOn = on;
      if (calm.matches) draw();
    },
  };
}
