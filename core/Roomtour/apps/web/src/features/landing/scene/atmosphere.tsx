/* eslint-disable react-hooks/immutability -- lights and materials are Three.js objects that change on each frame, outside React */
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BackSide, BufferGeometry, Color, type DirectionalLight, Float32BufferAttribute, Fog, type HemisphereLight, MathUtils, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PMREMGenerator, type PointLight, Scene, ShaderMaterial, SphereGeometry, Vector3,
  type WebGLRenderTarget,
} from "three";
import { sample, SKY, stage, type Sky } from "../stage";
import { mix, type Brand, type SceneMaterials } from "./materials";
import { hash } from "./textures";

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uTop, uMiddle, uHorizon, uGround, uGlow, uCloudColor, uSun, uMoon, uMoonColor;
  uniform float uDay, uNight, uCloud, uDrift;
  varying vec3 vDirection;

  float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float sum = 0.0, size = 0.5;
    for (int i = 0; i < 5; i++) { sum += noise(p) * size; p = p * 2.03 + 7.1; size *= 0.5; }
    return sum;
  }

  void main() {
    vec3 d = normalize(vDirection);
    float h = max(d.y, 0.0);
    vec3 sky = mix(uHorizon, uMiddle, smoothstep(0.0, 0.2, h));
    sky = mix(sky, uTop, smoothstep(0.12, 0.7, h));

    float toSun = max(dot(d, uSun), 0.0);
    sky += uGlow * (pow(toSun, 6.0) * 0.6 + pow(toSun, 60.0) * 0.6);
    float clear = 1.0 - uCloud;
    sky += uGlow * smoothstep(0.9993, 0.9997, toSun) * 8.0 * clear * uDay;

    // Stars: one point in a few cells of a grid.
    vec3 p = d * 170.0;
    float star = step(0.9955, hash3(floor(p))) * smoothstep(0.42, 0.1, length(fract(p) - 0.5));
    sky += uMoonColor * star * uNight * clear * smoothstep(0.02, 0.2, h);

    float toMoon = dot(d, uMoon);
    float disc = smoothstep(0.99935, 0.9995, toMoon);
    float marks = 0.75 + 0.35 * noise(d.xy * 90.0);
    sky = mix(sky, uMoonColor * 1.7 * marks, disc * uNight * (1.0 - uCloud * 0.95));
    sky += uMoonColor * (pow(max(toMoon, 0.0), 500.0) * 0.35 + pow(max(toMoon, 0.0), 40.0) * 0.1) * uNight * clear;

    vec2 plane = d.xz / (h + 0.14) * 0.9 + vec2(uDrift, uDrift * 0.4);
    float cover = smoothstep(0.62 - uCloud * 0.5, 0.86 - uCloud * 0.36, fbm(plane));
    float shade = 0.82 + 0.35 * fbm(plane * 1.7 + 3.0);
    sky = mix(sky, uCloudColor * shade, cover * smoothstep(0.0, 0.14, h) * 0.92);

    sky = mix(sky, uGround, smoothstep(0.0, -0.08, d.y));
    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const RAIN_VERTEX = /* glsl */ `
  attribute vec3 aDrop; // seed, speed, end of the line
  uniform float uTime, uAmount;
  varying float vFade;
  void main() {
    vec3 p = position;
    float fall = mod(aDrop.x * 16.0 + uTime * (11.0 + aDrop.y * 4.0), 16.0);
    p.y = 15.7 - fall + aDrop.z * 0.42;
    p.x += aDrop.z * 0.03;
    // No rain under the roof, the balcony or the carport.
    bool house = abs(p.x) < 6.4 && abs(p.z) < 5.4 && p.y < 7.4;
    bool balcony = p.x > -6.4 && p.x < 3.0 && p.z > 5.0 && p.z < 7.0 && p.y < 6.9;
    bool carport = p.x > 6.0 && p.x < 11.7 && p.z > -3.3 && p.z < 5.5 && p.y < 3.5;
    vFade = house || balcony || carport || fract(aDrop.x * 7.0) > uAmount ? 0.0 : 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;

const RAIN_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vFade;
  void main() {
    if (vFade < 0.99) discard;
    gl_FragColor = vec4(uColor, 0.34);
    #include <colorspace_fragment>
  }`;

/** The light at one hour. The scene moves between these. */
type Look = {
  hour: number;
  top: Color; middle: Color; horizon: Color; glow: Color; light: Color;
  /** Strength of the sun, of the light from the sky, and of the lamps. */
  sun: number; sky: number; lamps: number;
  exposure: number;
};

function looks(b: Brand): Look[] {
  const night = {
    top: mix(b.night, b.dusk, 0.03), middle: mix(b.night, b.dusk, 0.1), horizon: mix(b.night, b.dusk, 0.24),
    glow: new Color(0, 0, 0), light: mix(b.dusk, b.haze, 0.4), sun: 0, sky: 0.75, lamps: 1, exposure: 1.05,
  };
  const day = {
    top: mix(b.sky, b.night, 0.18), middle: b.sky.clone(), horizon: b.haze.clone(),
    glow: b["off-white"].clone().multiplyScalar(0.35), light: mix(b["off-white"], b.sand, 0.25), sun: 3.6, sky: 1.35, lamps: 0, exposure: 0.88,
  };
  const twilight = {
    top: mix(b.night, b.sky, 0.22), middle: mix(b.dusk, b.charcoal, 0.45), horizon: mix(mix(b.sunset, b.dusk, 0.45), b.charcoal, 0.25),
    glow: b.sunset.clone().multiplyScalar(0.45), light: b.sunset.clone(), sun: 0, sky: 1.15, lamps: 1, exposure: 1,
  };
  const low = {
    top: mix(b.sky, b.dusk, 0.35), middle: mix(b.sky, b.haze, 0.35), horizon: mix(b.sunset, b.haze, 0.25),
    glow: mix(b.sunset, b.lamp, 0.4).multiplyScalar(0.9), light: mix(b.sunset, b.lamp, 0.45), sun: 3.4, sky: 0.95, lamps: 0.35, exposure: 0.95,
  };
  return [
    { hour: 0, ...night }, { hour: 4.8, ...night }, { hour: 6, ...twilight },
    { hour: 7.2, ...low, light: mix(b.lamp, b.sand, 0.5), horizon: mix(b.lamp, b.haze, 0.6), lamps: 0.2 },
    { hour: 9.5, ...day }, { hour: 15.5, ...day }, {
      hour: 17.5, ...low, lamps: 0.45,
      middle: mix(mix(b.sky, b.haze, 0.5), b.lamp, 0.55), horizon: mix(b.lamp, b.sunset, 0.3),
    },
    { hour: 18.4, ...twilight }, { hour: 20, ...night }, { hour: 24, ...night },
  ];
}

const SHADOW_REACH = 36;

/** Lamps outside, and the places they move to while the visitor is inside. x, y, z, strength. */
const LAMPS: { out: number[]; in: number[] }[] = [
  { out: [-3.5, 2.6, 6.6, 16], in: [-2.6, 2.1, 2, 13] },
  { out: [1.8, 2.5, 6.3, 12], in: [0, 2.0, -3, 9] },
  { out: [8.8, 2.4, 2.5, 16], in: [-3.9, 2.0, -3, 9] },
  { out: [-2, 5.8, 6.2, 9], in: [1.75, 2.4, 2.4, 5] },
  { out: [-9, 2.4, 1, 10], in: [4.2, 2.1, 2, 11] },
];

/** Sun, moon, clouds, rain and lamps. It follows the scroll. */
export function Atmosphere({ brand, materials, light, still }: { brand: Brand; materials: SceneMaterials; light: boolean; still: boolean }) {
  const gl = useThree((s) => s.gl);
  const beam = useRef<DirectionalLight>(null);
  const dome = useRef<HemisphereLight>(null);
  const lamps = useRef<(PointLight | null)[]>([]);

  const kit = useMemo(() => {
    const color = () => ({ value: new Color() });
    const uniforms = {
      uTop: color(), uMiddle: color(), uHorizon: color(), uGround: color(), uGlow: color(), uCloudColor: color(),
      uMoonColor: { value: mix(brand.haze, brand["off-white"], 0.5) },
      uSun: { value: new Vector3(0, 1, 0) }, uMoon: { value: new Vector3(0, 1, 0) },
      uDay: { value: 1 }, uNight: { value: 0 }, uCloud: { value: 0 }, uDrift: { value: 0 },
    };
    const sky = new ShaderMaterial({ side: BackSide, depthWrite: false, uniforms, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT });

    const count = light ? 5000 : 14000;
    const [place, drop]: number[][] = [[], []];
    for (let i = 0; i < count; i++) {
      const [x, z] = [(hash(i, 31) - 0.5) * 56, (hash(i, 32) - 0.5) * 56 + 4];
      for (const end of [0, 1]) {
        place.push(x, 0, z);
        drop.push(hash(i, 33), hash(i, 34), end);
      }
    }
    const lines = new BufferGeometry();
    lines.setAttribute("position", new Float32BufferAttribute(place, 3));
    lines.setAttribute("aDrop", new Float32BufferAttribute(drop, 3));
    const rain = new ShaderMaterial({
      transparent: true, depthWrite: false, vertexShader: RAIN_VERTEX, fragmentShader: RAIN_FRAGMENT,
      uniforms: { uTime: { value: 0 }, uAmount: { value: 0 }, uColor: { value: brand.haze.clone() } },
    });

    // Glass, water and metal reflect the same sky.
    const mirror = new Scene();
    mirror.add(new Mesh(new SphereGeometry(20, 32, 20), sky));

    const now: Look = {
      hour: 0, top: new Color(), middle: new Color(), horizon: new Color(), glow: new Color(), light: new Color(),
      sun: 0, sky: 0, lamps: 0, exposure: 1,
    };
    return {
      uniforms, sky, lines, rain, mirror, looks: looks(brand), now,
      fog: new Fog(brand.haze, 34, 130),
      lampOff: mix(brand.stone, brand["off-white"], 0.5),
      lampOn: mix(brand.lamp, brand["off-white"], 0.45),
      farOn: mix(brand.lamp, brand.charcoal, 0.3),
      farOff: mix(brand.dusk, brand.charcoal, 0.6),
      wetTint: mix(brand.charcoal, brand.dusk, 0.3),
      drawn: { hour: -99, cloud: -99, shadow: new Vector3() },
    };
  }, [brand, light]);

  const reflections = useMemo(() => new PMREMGenerator(gl), [gl]);
  const target = useRef<WebGLRenderTarget | null>(null);
  useEffect(() => () => {
    target.current?.dispose();
    reflections.dispose();
  }, [reflections]);

  useFrame((state, frame) => {
    const { scene, invalidate } = state;
    // On a slow computer the sky must still keep up with the scroll and the text.
    const delta = Math.min(frame, 0.3);
    const { uniforms: u, now, drawn } = kit;

    // 1. Go to the sky of this place in the scroll.
    const [hour, cloud, rain] = sample(SKY, stage.progress, still);
    const wanted: Sky = { hour: hour % 24, cloud, rain };
    const sky = stage.sky;
    // The short way around the clock, so 23:00 to 01:00 is two hours.
    const gap = MathUtils.euclideanModulo(wanted.hour - sky.hour + 12, 24) - 12;
    const speed = still ? 1 : 1 - Math.exp(-7 * delta);
    sky.hour = MathUtils.euclideanModulo(sky.hour + gap * speed, 24);
    const slow = still ? 1 : 1 - Math.exp(-3.5 * delta);
    sky.cloud += (wanted.cloud - sky.cloud) * slow;
    sky.rain += (wanted.rain - sky.rain) * slow;

    // 2. The light of this hour.
    const n = Math.max(1, kit.looks.findIndex((l) => l.hour >= sky.hour));
    const [a, b] = [kit.looks[n - 1], kit.looks[n]];
    const t = MathUtils.smoothstep(sky.hour, a.hour, b.hour);
    for (const key of ["top", "middle", "horizon", "glow", "light"] as const) now[key].lerpColors(a[key], b[key], t);
    for (const key of ["sun", "sky", "lamps", "exposure"] as const) now[key] = MathUtils.lerp(a[key], b[key], t);
    const day = MathUtils.clamp(now.sun / 3.4, 0, 1);

    // The sun rises on the right, stands over the street at noon, and sets on the left.
    const arc = ((sky.hour - 6) / 12) * Math.PI;
    u.uSun.value.set(Math.cos(arc) * 0.95, Math.sin(arc) * 0.85, 0.5 - MathUtils.smoothstep(sky.hour, 16.4, 17.7) * 0.9).normalize();
    const late = MathUtils.euclideanModulo(sky.hour - 12, 24) - 9.5;
    u.uMoon.value.set(-0.3 + late * 0.07, 0.43 - Math.abs(late) * 0.025, -0.85).normalize();
    const night = 1 - MathUtils.smoothstep(u.uSun.value.y, -0.3, -0.04);

    const grey = sky.cloud * sky.cloud;
    const dull = u.uCloudColor.value.copy(brand.haze).lerp(brand.dusk, 0.25 + sky.rain * 0.35).multiplyScalar(MathUtils.lerp(0.07, 0.85, day));
    if (now.glow.r > 0.1) dull.lerp(now.horizon, 0.45 * (1 - grey));
    u.uTop.value.copy(now.top).lerp(dull, grey * 0.8);
    u.uMiddle.value.copy(now.middle).lerp(dull, grey * 0.8);
    u.uHorizon.value.copy(now.horizon).lerp(dull, grey * 0.85);
    u.uGlow.value.copy(now.glow).multiplyScalar(1 - grey);
    u.uGround.value.copy(brand.charcoal).multiplyScalar(0.25 + day * 0.75);
    u.uDay.value = day;
    u.uNight.value = night;
    u.uCloud.value = sky.cloud;
    u.uDrift.value = sky.hour * 0.16;

    kit.fog.color.copy(u.uHorizon.value);
    kit.fog.near = 34 - sky.rain * 18;
    kit.fog.far = 130 - sky.rain * 55;
    scene.fog = kit.fog;
    gl.toneMappingExposure = now.exposure;

    // 3. One strong light: the sun, and the moon when the sun is down.
    const inside = (1 - MathUtils.smoothstep(state.camera.position.z, 4.2, 5.6)) * (Math.abs(state.camera.position.x) < 6.2 ? 1 : 0);
    if (beam.current && dome.current) {
      const isSun = now.sun > 0.02;
      if (isSun) {
        beam.current.position.copy(u.uSun.value).multiplyScalar(SHADOW_REACH);
        beam.current.color.copy(now.light);
        beam.current.intensity = now.sun * (1 - grey * 0.92);
      } else {
        // Higher than the disc in the sky, so the shadows stay in the garden.
        beam.current.position.copy(u.uMoon.value).setY(0.75).normalize().multiplyScalar(SHADOW_REACH);
        beam.current.color.copy(u.uMoonColor.value).lerp(brand.sky, 0.45);
        beam.current.intensity = 1.5 * night * (1 - grey * 0.85);
      }
      dome.current.color.copy(u.uMiddle.value).lerp(brand["off-white"], 0.35 + inside * 0.45);
      // Indoors the light comes back from pale walls, not from the lawn.
      dome.current.groundColor.copy(brand.taupe).lerp(brand.charcoal, 0.5).lerp(brand["off-white"], inside * 0.6);
      dome.current.intensity = now.sky * (1 + grey * 0.35) * (night > 0.5 ? 0.9 : 1);

      if (drawn.shadow.distanceToSquared(beam.current.position) > 0.12) {
        drawn.shadow.copy(beam.current.position);
        gl.shadowMap.needsUpdate = true;
      }
    }

    // 4. Lamps. Rain is dark, so they turn on then too.
    const on = Math.max(now.lamps, grey * 0.55);
    lamps.current.forEach((lamp, i) => {
      const place = inside > 0.5 ? LAMPS[i].in : LAMPS[i].out;
      lamp?.position.set(place[0], place[1], place[2]);
      if (!lamp) return;
      lamp.intensity = place[3] * on;
      lamp.color.copy(brand.lamp).lerp(brand["off-white"], inside * 0.6);
    });
    for (const material of Object.values(materials)) {
      if (!(material instanceof MeshStandardMaterial)) continue;
      const { glow, dry } = material.userData;
      if (glow) material.emissiveIntensity = glow * on * (1 - inside * 0.85);
      if (dry) {
        material.roughness = MathUtils.lerp(dry.roughness, 0.18, sky.rain * 0.85);
        material.color.copy(dry.color).lerp(kit.wetTint, sky.rain * 0.45);
      }
    }
    (materials.lamp as MeshBasicMaterial).color.lerpColors(kit.lampOff, kit.lampOn, on);
    (materials.farLight as MeshBasicMaterial).color.lerpColors(kit.farOff, kit.farOn, now.lamps);

    // 5. Rain, and the reflections of the sky.
    // The last bit of the change is not drawn, so no drop stays in a clear sky.
    kit.rain.uniforms.uAmount.value = MathUtils.smoothstep(sky.rain, 0.03, 1);
    if (sky.rain > 0.02 && !still) kit.rain.uniforms.uTime.value += delta;
    kit.rain.uniforms.uColor.value.copy(brand.haze).multiplyScalar(0.35 + day * 0.65);
    if (Math.abs(sky.hour - drawn.hour) > 0.35 || Math.abs(sky.cloud - drawn.cloud) > 0.15) {
      drawn.hour = sky.hour;
      drawn.cloud = sky.cloud;
      const before = target.current;
      target.current = reflections.fromScene(kit.mirror, 0, 0.1, 50);
      scene.environment = target.current.texture;
      before?.dispose();
    }
    scene.environmentIntensity = MathUtils.lerp(0.55, 0.7, day);

    const moving = Math.abs(gap) > 0.01 || Math.abs(wanted.cloud - sky.cloud) > 0.01 || Math.abs(wanted.rain - sky.rain) > 0.01;
    if (moving || (sky.rain > 0.02 && !still)) invalidate();
  });

  return (
    <>
      {/* Drawn last, so the clouds cost nothing behind the house. */}
      <mesh scale={160} renderOrder={1} material={kit.sky} frustumCulled={false}>
        <sphereGeometry args={[1, 32, 20]} />
      </mesh>
      <lineSegments geometry={kit.lines} material={kit.rain} frustumCulled={false} />
      <hemisphereLight ref={dome} />
      <directionalLight
        ref={beam}
        castShadow
        shadow-mapSize={light ? [1024, 1024] : [2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        shadow-radius={3}
      >
        <orthographicCamera attach="shadow-camera" args={[-24, 24, 24, -24, 1, 80]} />
      </directionalLight>
      {LAMPS.map((_, i) => (
        <pointLight key={i} ref={(lamp) => { lamps.current[i] = lamp; }} color={brand.lamp} distance={10} />
      ))}
    </>
  );
}
