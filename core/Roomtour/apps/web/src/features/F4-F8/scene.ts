import { pictureSize } from "../F11/pictures";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { windEnters } from "./airflow.ts";
import { Pace } from "./device.ts";
import { footprint, hasWallBehind, solids, type Item } from "./fit.ts";
import { buildItem } from "./furniture.ts";
import {
  boundary, homeCentre, openingsOf, SIDES, sideOf, wallPieces, type Face, type Home, type Level, type Opening, type Room, type Side,
} from "./home.ts";
import { ART_MODELS } from "./models.ts";
import { buildingOf, facade, type Building } from "./facade.ts";
import { hazeOf, openSky, setOutdoors } from "./outdoors.ts";
import { frontOf, land, street, type Blocker } from "./street.ts";
import { surroundings } from "./surroundings.ts";
import { standsBetween, toAround, toRing } from "./area.ts";
import { clear, daySky, greySky, Kit, nightSky, onAssets } from "./kit.ts";
import { hasCurtains, LOOKS, roomFinish, type RoomLook, type Wall } from "./looks.ts";
import { mix, NIGHT, type Finish, type Palette } from "./materials.ts";
import { PhotoView, type Daylight } from "./photo.ts";
import type { Area } from "@/api";
import { HEAD, moveOnFloor, SPEED, TURN_SPEED, type Rect, type Spot } from "../plan-to-home/parts/three/walk.ts";
import { DOOR_TOP, drawnWalls, insets, sillOf, topOf, type DrawnWall, type Frame } from "./walls.ts";
import { buildCeiling, buildRoomWall, type Hole } from "./room-design.ts";

export type Sky = "sunny" | "cloudy" | "rain";
export type SunPoint = { azimuth: number; altitude: number };

export type SceneInput = {
  colours: Palette;
  home: Home;
  levels: Level[];
  levelIndex: number;
  northDeg: number;
  wallColours: Record<string, string>;
  finishes: Record<string, Finish>;
  rooms: Record<string, RoomLook>;
  walls: Record<string, Wall>;
  /** The room to stand in, or null for the view from above. */
  inside: string | null;
  /** The view from the street: the full building with all its floors and its roof. */
  outside?: boolean;
  /** Only for `outside`: the floor of a flat in its building. null marks no floor. */
  unitFloor?: number | null;
  /** Only for `outside`: a paint for the outer walls, in place of brick or plaster. */
  facade?: string | null;
  /**
   * Only for `outside`: the real buildings and roads at the address. null while they load.
   * Without an address it is undefined, and the street is an example.
   */
  area?: Area | null;
  /** Show the sky behind the home, so a person sees the weather. In a room it always shows. */
  showSky?: boolean;
  lamps: boolean;
  items: Item[];
  selectedItem: string | null;
  badItems: ReadonlySet<string>;
  closed: ReadonlySet<string>;
  /** null when the sunlight check is off. */
  sun: SunPoint | null;
  sunPath: SunPoint[];
  sky: Sky;
  /** null when no arrows must show. */
  windFromDeg: number | null;
  /** Only to look: a drag on the furniture turns the view, and nothing moves (F12). */
  fixed?: boolean;
  /** The camera stands far enough for a home of this size, in metres. Two views with the same value have the same scale (F12). */
  across?: number;
};

/** A person in the scene, whose middle is the middle of the home. Yaw and pitch in radians, 0 looks to the top of the plan. */
export type Stand = { x: number; z: number; yaw: number; pitch: number };

/** The camera of the view from above, around the middle of the home. */
export type View = { position: [number, number, number]; target: [number, number, number] };

/** Where a person stands in the home, in the metres of the plan. `angle` in degrees: 0 looks right, 90 looks down. */
export type Pose = { x: number; y: number; angle: number };

export type SceneEvents = {
  onSelectItem: (id: string | null) => void;
  onMoveItem: (id: string, x: number, y: number) => void;
  /** The drag of an item is over. */
  onDropItem?: () => void;
  onPickWall: (key: string) => void;
  /** The user walked into a different room. */
  onEnter: (roomId: string) => void;
  /** The user tapped anything in this room. It changes nothing in the view. */
  onTapRoom: (roomId: string) => void;
  /** True while the photo of the room is not complete. */
  onPhoto: (busy: boolean) => void;
  /** True when a person can ask for a photo of this view, with `makePhoto`. Only on a slow device. */
  onPhotoOffer?: (offer: boolean) => void;
  /** Screen position of each label: a room ID, "north" or "sun". */
  onLabels: (positions: Map<string, { x: number; y: number; visible: boolean; partly: boolean }>) => void;
  /** After each drawing: how far north is from the top of the screen, in degrees clockwise. */
  onCompass?: (degrees: number) => void;
  /** A person turned, moved or zoomed the view from above. */
  onView?: (view: View) => void;
  /** After each drawing: where the person stands. Null in the view from above. */
  onPose?: (pose: Pose | null) => void;
};

export const wallKey = (face: Face) => `${face.room.id}:${face.side}`;
const RAD = Math.PI / 180;
const OUTER = 0.18;
const INNER = 0.1;
const SLAB = 0.2;
/** The direction from a side of a room into the room. */
const INTO: Record<Side, [number, number]> = { top: [0, 1], bottom: [0, -1], left: [1, 0], right: [-1, 0] };
const box = new THREE.BoxGeometry(1, 1, 1);
box.userData.shared = true;

/** The height of a person's eyes. */
const EYE = 1.35;
/** A door leaf nearer than this to the camera fills the picture of a clip. */
const NEAR_DOOR = 0.45;
const RAILING = 1.05;
/** Lower than this, in degrees from straight above, a person looks at the home from outside. Its outer walls then show. */
const FROM_SIDE = 55;
/** The view is still after this time without a move. */
const STILL_MS = 200;
/** During a move, look this often which rooms show. */
const LOOK_MS = 120;
/** Rain: the number of drops, how far around the home they fall, and their speed. Metres and seconds. */
const DROPS = 2600;
const RAIN_REACH = 10;
const RAIN_SPEED = 13;
const DROP = 0.45;
/** Rain needs a drawing so often. */
const RAIN_MS = 30;
/** With drawings slower than this, the drops stand still, so the view stays quick. */
const RAIN_SLOW_MS = 110;
/** With fewer points than this, a person sees squares. */
const LEAST_RATIO = 0.7;
/** A door wider than this is a sliding glass door, for example to a balcony. */
const GLASS_DOOR = 1.6;
const holesOf = (level: Level, r: Room, side: Side) => {
  const b = boundary(r, side);
  return level.openings.filter((o) => sideOf(r, o) === side).map((o) => {
    const at = (b.horizontal ? o.x : o.y) - b.from;
    return { o, hole: { from: at - o.width / 2, to: at + o.width / 2, bottom: sillOf(o), top: topOf(o) } satisfies Hole };
  });
};

/** The simple 3D view of this part. Hardik's 3D view replaces it later. */
export class HomeView {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
  private controls: OrbitControls;
  private structure = new THREE.Group();
  private furniture = new THREE.Group();
  private air = new THREE.Group();
  private sky = new THREE.Group();
  private light = new THREE.DirectionalLight();
  /** The ceiling lamps of the room, as one soft light with a shadow. */
  private ceilingLight = new THREE.SpotLight(undefined, 0, 9, 1.35, 1, 1.4);
  private wallLights = [new THREE.PointLight(undefined, 0, 2.6, 1.8), new THREE.PointLight(undefined, 0, 2.6, 1.8)];
  private inner = new THREE.Group();
  private photo: PhotoView;
  private sceneChanged = true;
  /** Models that came after the last drawing. One rebuild is enough for all of them. */
  private arrived = new Set<string>();
  private shadowKey = "";
  private stopWaiting: () => void;
  private ambient = new THREE.HemisphereLight();
  private kit!: Kit;
  private ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  private rain: THREE.LineSegments;
  private rainHeight = 12;
  private rainFrame = 0;
  private rainAt = 0;
  private slowRain = 0;
  private preparing: Promise<void> | null = null;
  /** The things of the street that can hide the building. */
  private blockers: Blocker[] = [];
  /** The light of a room for the reflections, and the light of the open sky with the texture it comes from. */
  private roomLight: THREE.Texture;
  private skyLight: { of: THREE.Texture; target: THREE.WebGLRenderTarget } | null = null;
  private outerWalls: { mesh: THREE.Mesh; normal: THREE.Vector3; look: THREE.Material | THREE.Material[] }[] = [];
  /** The designs on the outer walls. They go away together with their wall. */
  private outerDecor: { group: THREE.Object3D; normal: THREE.Vector3 }[] = [];
  /** All walls, to know which rooms the camera can see. */
  private walls: THREE.Mesh[] = [];
  /** The points of each label. The first one is its place, the others are more places in the same room. */
  private labels = new Map<string, THREE.Vector3[]>();
  private input?: SceneInput;
  private colours!: Palette;
  /** The strength of the sky light outside. */
  private daylight = 1;
  /** 1 by day and 0 at night, for the view from above. */
  private day = 1;
  private frame = 0;
  /** True while a person turns the view or moves an item. */
  private moving = false;
  private stillTimer = 0;
  private held = false;
  /** True while a second view leads this one, so that the two do not answer each other. */
  private following = false;
  private pace = new Pace();
  /** The pixel ratio of a still view. */
  private ratio = 1;
  private gap = 0;
  /** Where each label was at the last look for the walls in front of it. */
  private seen = new Map<string, { position: THREE.Vector3 | null; partly: boolean }>();
  private seenAt = 0;
  /** Where a person in a room stands. */
  private eye = new THREE.Vector3();
  /** Set when a different part of the app moves the person, for example with a joystick. */
  private stood: Stand | null = null;
  private drag: { id: string; plane: THREE.Plane; dx: number; dz: number } | null = null;
  private down: { x: number; y: number } | null = null;
  /** The keys that a person holds, and the round control: from -1 to 1, y is forward. */
  private keys = new Set<string>();
  private stick = { x: 0, y: 0 };
  private stepFrame = 0;
  private stepAt = 0;
  private resize: ResizeObserver;

  constructor(private canvas: HTMLCanvasElement, photo: HTMLCanvasElement | null, private events: SceneEvents) {
    this.photo = new PhotoView(photo, (busy, offer) => {
      events.onPhoto(busy);
      events.onPhotoOffer?.(offer);
    });
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Only a change makes new shadows, not each turn of the head.
    this.renderer.shadowMap.autoUpdate = false;
    // It keeps the colours of paint and fabric true.
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    // Stone, brass and glass need something to reflect.
    this.roomLight = this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    pmrem.dispose();

    // Before OrbitControls, so that a drag of furniture does not turn the camera.
    canvas.addEventListener("pointerdown", this.pointerDown);
    canvas.addEventListener("pointermove", this.pointerMove);
    canvas.addEventListener("pointerup", this.pointerUp);
    canvas.addEventListener("pointercancel", this.pointerUp);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.addEventListener("change", () => {
      if (this.held) this.move();
      this.requestRender();
      if (!this.following && this.input && !this.input.inside) {
        this.events.onView?.({ position: this.camera.position.toArray(), target: this.controls.target.toArray() });
      }
    });
    this.controls.addEventListener("start", () => { this.held = true; });
    this.controls.addEventListener("end", () => { this.held = false; });

    this.light.castShadow = true;
    this.light.shadow.mapSize.set(2048, 2048);
    this.light.shadow.bias = -0.0004;
    this.light.shadow.normalBias = 0.03;
    Object.assign(this.light.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 80 });

    this.rain = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(DROPS * 6), 3)),
      new THREE.LineBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false }),
    );
    this.rain.visible = false;
    this.rain.frustumCulled = false;

    this.ceilingLight.castShadow = true;
    this.ceilingLight.shadow.mapSize.set(1024, 1024);
    this.ceilingLight.shadow.radius = 7;
    this.ceilingLight.shadow.normalBias = 0.03;
    this.scene.add(
      this.structure, this.furniture, this.air, this.sky, this.inner, this.rain, this.ambient, this.light, this.light.target,
      this.ceilingLight, this.ceilingLight.target, ...this.wallLights,
    );
    this.stopWaiting = onAssets((asset) => {
      // The small pictures of the panel also load things. They do not change this room.
      if (!this.input || !(typeof asset === "string" ? this.kit.models.has(asset) : this.kit.uses(asset))) return;
      if (typeof asset === "string") this.arrived.add(asset);
      this.sceneChanged = true;
      this.requestRender();
    });
    this.resize = new ResizeObserver(this.fit);
    this.resize.observe(canvas.parentElement!);
    this.fit();
  }

  update(input: SceneInput) {
    const old = this.input;
    if (old && (Object.keys(input) as (keyof SceneInput)[]).every((k) => old[k] === input[k])) return;
    this.input = input;
    this.sceneChanged = true;
    this.colours = input.colours;
    // New tokens, for example after a change of the theme: make every material again.
    const recolour = old?.colours !== input.colours;
    if (recolour) {
      this.kit?.dispose();
      this.kit = new Kit(input.colours);
      clear(this.furniture);
    }
    const changed = (...keys: (keyof SceneInput)[]) => recolour || !old || keys.some((k) => old[k] !== input[k]);
    // A step to the street, or back.
    const moved = !!old && this.onStreet(old) !== this.onStreet(input);
    if (changed("home", "levels", "levelIndex", "wallColours", "finishes", "closed", "rooms", "walls", "unitFloor", "facade", "area", "showSky") || (!!input.area && this.onStreet(input) && changed("northDeg")) || moved || (old?.windFromDeg === null) !== (input.windFromDeg === null)) this.buildStructure(input);
    if (changed("home", "levels", "levelIndex", "items", "selectedItem", "badItems")) this.buildFurniture(input);
    if (changed("home", "levels", "levelIndex", "northDeg", "closed", "windFromDeg")) this.buildAir(input);
    if (changed("home", "levels", "levelIndex", "northDeg", "sun", "sunPath", "sky", "unitFloor") || moved) this.buildSky(input);
    if (changed("home", "levels", "levelIndex", "inside", "rooms", "walls", "wallColours", "lamps", "sky", "sun", "sunPath", "northDeg", "outside", "showSky")) this.buildInside(input);
    if (input.showSky) setOutdoors(this.kit, input.sky === "rain", 1 - this.day);
    this.furniture.visible = !this.onStreet(input);
    if (this.rain.visible && !this.rainFrame) this.rainFrame = requestAnimationFrame(this.fall);
    if (!old || old.home !== input.home || old.across !== input.across || (old.inside === null) !== (input.inside === null) || (moved || (this.onStreet(input) && changed("levels", "unitFloor")))) this.resetCamera();
    else if (input.inside) {
      // A walk to a different room already moved the camera.
      // A new look turns the person to its designed wall.
      if (old.inside !== input.inside ? this.roomAt(this.camera.position)?.id !== input.inside : old.rooms[input.inside]?.look !== input.rooms[input.inside]?.look) this.resetCamera();
    } else if (old.levelIndex !== input.levelIndex) {
      const dy = this.floorY(input.levelIndex) - this.floorY(old.levelIndex);
      this.controls.target.y += dy;
      this.camera.position.y += dy;
      this.controls.update();
    }
    // A hanging lamp takes the place of the fan.
    for (const ceiling of this.inner.children) {
      const fan = ceiling.getObjectByName("fan");
      if (fan) fan.visible = !input.items.some((i) => i.type === "hangingLamp" && i.roomId === ceiling.name);
    }
    this.turnSky(input);
    if (this.onStreet(input) && (!old || moved)) {
      // The street has many new materials. The browser prepares them first, and the page does not stop.
      const mine = (this.preparing = this.renderer.compileAsync(this.scene, this.camera).catch(() => null).then(() => {
        if (this.preparing === mine) this.preparing = null;
        this.requestRender();
      }));
    }
    this.requestRender();
  }

  resetCamera() {
    if (!this.input) return;
    const room = this.standingIn(this.input);
    const outside = !room;
    // A whole floor of a building is much larger than a home, so the camera stands further away.
    const { rooms } = this.input.levels[this.input.levelIndex];
    const across = Math.max(this.input.across ?? 0, Math.hypot(
      Math.max(...rooms.map((r) => r.x + r.w)) - Math.min(...rooms.map((r) => r.x)),
      Math.max(...rooms.map((r) => r.y + r.d)) - Math.min(...rooms.map((r) => r.y))
    ));
    // A narrow screen needs more distance.
    const distance = Math.min(Math.max(18, across) * Math.max(1, 1.4 / this.camera.aspect), 140);
    // The sun is 35 m away. Its shadows must reach all rooms, also those behind it on a large floor.
    const reach = Math.max(11, across / 2 + 1);
    const sun = this.light.shadow.camera;
    Object.assign(sun, { left: -reach, right: reach, top: reach, bottom: -reach, near: Math.min(1, 30 - reach), far: Math.max(80, 45 + reach) });
    sun.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
    Object.assign(this.controls, {
      enableZoom: outside, enablePan: outside, rotateSpeed: outside ? 1 : -0.35,
      minDistance: outside ? 4 : 0, maxDistance: outside ? Math.max(45, distance * 1.8) : 1, maxPolarAngle: (outside ? 80 : 125) * RAD, minPolarAngle: (outside ? 0 : 50) * RAD,
    });
    this.camera.near = this.input.outside && outside ? 0.5 : outside ? 0.1 : 0.04;
    this.camera.far = 2000;
    this.camera.fov = outside ? 42 : this.camera.aspect > 1.3 ? 56 : this.camera.aspect > 0.8 ? 66 : 78;
    this.camera.updateProjectionMatrix();
    if (room) return this.stood ? this.stand(this.stood) : this.enter(room);
    if (this.input.outside) {
      // Far enough for the full height, on a wide and on a narrow screen.
      const building = this.building(), { bottom, top } = building, y = (bottom + top) / 2, front = frontOf(this.input.home, building);
      const away = Math.max(across * Math.max(0.8, 1.1 / this.camera.aspect), (top - bottom) * 1.25) + across * 0.75;
      // The shadows of the garden, the road and the houses next door.
      const reachOut = Math.max(reach, Math.hypot(across, top - bottom) / 2 + 16);
      Object.assign(sun, { left: -reachOut, right: reachOut, top: reachOut, bottom: -reachOut, near: Math.min(1, 30 - reachOut), far: 45 + reachOut * 2 });
      sun.updateProjectionMatrix();
      this.controls.maxDistance = away * 2.5;
      this.controls.maxPolarAngle = 88 * RAD;
      this.controls.target.set(0, y, 0);
      // In front of the main door, a little to the side.
      this.camera.position.set(front.x * 0.84 + front.z * 0.5, 0.15, front.z * 0.84 - front.x * 0.5).multiplyScalar(away);
      this.camera.position.y += y;
      this.controls.update();
      return this.requestRender();
    }
    const y = this.floorY(this.input.levelIndex) + 0.6;
    this.controls.target.set(0, y, 0);
    this.camera.position.set(distance * 0.28, y + distance * 0.78, distance * 0.56);
    this.controls.update();
    this.requestRender();
  }

  /** Stand where the camera of a second view stands. */
  follow({ position, target }: View) {
    if (!this.input || this.input.inside) return;
    this.following = true;
    this.camera.position.fromArray(position);
    this.controls.target.fromArray(target);
    this.move();
    this.controls.update();
    this.following = false;
    this.requestRender();
  }

  private onStreet = (input: SceneInput) => !!input.outside && !input.inside;

  /** The full building of this home, and where its ground and its roof are. */
  private building(input = this.input!): Building {
    return buildingOf(input.home, input.levels, input.unitFloor === undefined ? input.home.unitFloor : input.unitFloor, input.home.ceiling + SLAB);
  }

  /** Look straight down on one room, to place its furniture. */
  above(roomId: string) {
    const input = this.input, level = input?.levels[input.levelIndex], r = level?.rooms.find((x) => x.id === roomId);
    if (!r || input!.inside) return;
    const c = homeCentre(level!), half = Math.tan((this.camera.fov / 2) * RAD);
    const away = Math.max((r.d + 1.2) / 2 / half, (r.w + 1.2) / 2 / half / this.camera.aspect) + input!.home.ceiling;
    this.controls.target.set(r.x + r.w / 2 - c.x, this.floorY(input!.levelIndex), r.y + r.d / 2 - c.y);
    // A little to the front, so the top of the plan stays at the top of the screen.
    this.camera.position.copy(this.controls.target).add(new THREE.Vector3(0, away, away * 0.001));
    this.controls.update();
    this.requestRender();
  }

  private standingIn = (input: SceneInput) =>
    (input.inside && input.levels[input.levelIndex].rooms.find((r) => r.id === input.inside)) || null;

  private roomAt(p: THREE.Vector3) {
    const level = this.input!.levels[this.input!.levelIndex], c = homeCentre(level);
    const x = p.x + c.x, y = p.z + c.y;
    return level.rooms.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.d);
  }

  /** Is there furniture at this point? */
  private taken(r: Room, { x, z }: THREE.Vector3) {
    const input = this.input!, c = homeCentre(input.levels[input.levelIndex]);
    return input.items.some((i) => i.roomId === r.id && i.type !== "rug" && solids(i).some((f) =>
      x + c.x > f.x1 - 0.25 && x + c.x < f.x2 + 0.25 && z + c.y > f.y1 - 0.25 && z + c.y < f.y2 + 0.25));
  }

  /** Stand in the line of the sunlight through the largest window of this wall, and look at the sun. */
  faceSun(roomId: string, side: Side, sun: SunPoint) {
    const input = this.input, r = input && this.standingIn(input);
    if (!r || r.id !== roomId) return;
    const level = input.levels[input.levelIndex], c = homeCentre(level), wall = 0.35;
    const [window] = openingsOf(level, r, input.home.sharedSides).filter((o) => o.side === side && o.toOutside && o.kind === "window").sort((a, b) => b.width - a.width);
    // The half of the window without glass, away from the frame in the middle.
    const flat = side === "top" || side === "bottom", part = window.width / 4;
    const at = new THREE.Vector3(window.x - c.x - (flat ? part : 0), 0, window.y - c.y - (flat ? 0 : part)), to = this.direction({ ...sun, altitude: 0 }, input.northDeg);
    for (let away = 6; away > 0.8; away -= 0.1) {
      const spot = at.clone().addScaledVector(to, -away), x = spot.x + c.x, y = spot.z + c.y;
      if (x < r.x + wall || x > r.x + r.w - wall || y < r.y + wall || y > r.y + r.d - wall || this.taken(r, spot)) continue;
      return this.look(spot, at);
    }
    this.enter(r, side);
  }

  /** Stand at the end of the room that shows its designed wall, a little to one side. */
  private enter(r: Room, side?: Side) {
    const input = this.input!, c = homeCentre(input.levels[input.levelIndex]);
    const [dx, dz] = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] }[side ?? input.rooms[r.id]?.feature ?? "top"];
    const mx = r.x + r.w / 2 - c.x, mz = r.y + r.d / 2 - c.y, back = Math.max(0.3, (dx ? r.w : r.d) / 2 - 0.32), wide = dx ? r.d : r.w;
    // The first free place from the back wall, so nobody stands in a cupboard.
    const at = (away: number, across: number) => new THREE.Vector3(mx - dx * away + dz * across, 0, mz - dz * away - dx * across);
    // In the middle and far back, as a photographer stands. The view goes straight to the wall.
    let from = at(back, 0), to = at(-back, 0), best = Infinity;
    for (let away = back; away > -back / 2; away -= 0.1) for (const part of [0, 0.07, -0.07, 0.14, -0.14, 0.22, -0.22, 0.3, -0.3]) {
      const cost = back - away + 3 * Math.abs(part) * wide, spot = at(away, part * wide);
      if (cost >= best || this.taken(r, spot)) continue;
      [from, to, best] = [spot, at(-back, part * wide), cost];
    }
    this.look(from, to);
  }

  /** Put the person here. After this, a drag on the view does nothing: the caller moves the person. */
  stand(at: Stand) {
    this.stood = at;
    this.controls.enabled = false;
    if (!this.input?.inside) return;
    this.eye.set(at.x, this.floorY(this.input.levelIndex) + EYE, at.z);
    this.camera.position.copy(this.eye);
    const flat = Math.cos(at.pitch);
    this.controls.target.set(-Math.sin(at.yaw) * flat, Math.sin(at.pitch), -Math.cos(at.yaw) * flat).multiplyScalar(0.05).add(this.eye);
    this.camera.lookAt(this.controls.target);
    this.move();
    this.requestRender();
  }

  /** Turn a person in the room to one wall. */
  face(roomId: string, side: Side) {
    const room = this.input && this.standingIn(this.input);
    if (room?.id === roomId) this.enter(room, side);
  }

  /** Put the eyes above one point of the floor, and look to a different one. */
  private look(from: THREE.Vector3, to: THREE.Vector3) {
    const y = this.floorY(this.input!.levelIndex) + EYE;
    this.camera.position.copy(from).setY(y);
    this.eye.copy(this.camera.position);
    // The controls turn around a point just in front of the eyes, so a drag turns the head.
    this.controls.target.copy(to).sub(from).setY(0).normalize().multiplyScalar(0.05).add(this.camera.position);
    this.controls.target.y -= 0.0012;
    this.controls.update();
    this.requestRender();
  }

  /** The ceiling, the lamps and the sky for a person in the room. */
  private buildInside(input: SceneInput) {
    clear(this.inner);
    const level = input.levels[input.levelIndex], c = homeCentre(level), y = this.floorY(input.levelIndex);
    const room = this.standingIn(input);
    this.scene.background = null;
    this.scene.fog = null;
    this.scene.environment = this.roomLight;
    this.scene.environmentRotation.y = 0;
    this.scene.backgroundIntensity = 1;
    // Inside, the same soft colours as the photo.
    this.renderer.toneMapping = room ? THREE.AgXToneMapping : THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = room ? 1.35 : 1;
    // On the street, the sky has the sun, and the small compass shows the north.
    this.sky.visible = !room && !this.onStreet(input);
    this.scene.environmentIntensity = 0.05 + 0.4 * this.day;
    // At night the lamps light the whole room.
    this.ambient.intensity = room ? Math.max(this.daylight * (input.lamps ? 0.72 : 0.45), input.lamps ? 1.1 : 0) : this.daylight * 0.62;
    // Light floors and walls send white light back to the ceiling.
    if (room) {
      // The same white light as in the photo.
      this.ambient.color.set(mix(this.colours.sky, this.colours.custom, 0.5));
      this.ambient.groundColor.copy(this.ambient.color).multiplyScalar(1.25);
    } else {
      this.ambient.color.set(mix(NIGHT.light, this.colours.sky, this.day));
      this.ambient.groundColor.set(this.colours.earth);
    }
    if (!room && input.showSky) {
      const up = input.sun?.altitude ?? 45, night = up < -4;
      const sky = night && input.sky === "sunny" ? nightSky() : openSky(input.sky, up), dim = night && input.sky === "sunny" ? 1.5 : 0.08 + 0.92 * this.day;
      this.scene.background = sky;
      this.scene.backgroundIntensity = dim;
      const to = this.direction(input.sun ?? { azimuth: 180, altitude: 0 }, input.northDeg);
      this.scene.backgroundRotation.y = this.scene.environmentRotation.y = Math.atan2(-to.z, to.x);
      // A tower needs a camera far away, so there the haze starts later.
      const tower = this.onStreet(input) ? this.building(input) : null, high = tower ? tower.top - tower.bottom : 0;
      this.scene.fog = new THREE.Fog(night && input.sky === "sunny" ? NIGHT.low : new THREE.Color(hazeOf(input.sky, up)).multiplyScalar(dim), 70 + high * 3, 230 + high * 5);
      if (input.outside) {
        // The open sky lights the building, and the windows show it.
        if (this.skyLight?.of !== sky) {
          const pmrem = new THREE.PMREMGenerator(this.renderer);
          this.skyLight?.target.dispose();
          this.skyLight = { of: sky, target: pmrem.fromEquirectangular(sky) };
          pmrem.dispose();
        }
        this.scene.environment = this.skyLight.target.texture;
        this.scene.environmentIntensity = night ? 0.5 : dim * 1.7;
        this.ambient.color.set(this.colours.daylight);
        this.ambient.intensity = night ? 0.5 : 0.6 * this.day;
      }
    }
    if (room) {
      const day = input.sun ? Math.min(1, Math.max(0, Math.sin(input.sun.altitude * RAD) * 5 + 0.15)) : 1;
      this.scene.background = new THREE.Color(mix(this.colours.sky, this.colours.custom, 0.35)).multiplyScalar(day * (input.sky === "sunny" ? 5 : 2.5) + 0.02);
      this.scene.environmentIntensity = (0.16 + 0.2 * day) * (input.sky === "sunny" ? 1 : 0.8);
      const night = !!input.sun && input.sun.altitude < -4;
      if (night && input.sky === "sunny") {
        this.scene.background = nightSky();
        this.scene.backgroundIntensity = 3.5;
      } else if (input.sun && input.sky === "sunny") {
        const to = this.direction(input.sun, input.northDeg);
        // A window is not high, so a sun a little above it is drawn in it. The sunlight in the room keeps the true height.
        const up = input.sun.altitude;
        this.scene.background = daySky(up < 5 || up > 25 ? up : up < 15 ? 5 : up * 2 - 25);
        this.scene.backgroundIntensity = 3 * day;
        this.scene.backgroundRotation.y = Math.atan2(-to.z, to.x);
      }
      else if (!night && input.sky !== "sunny") {
        // The same clouds as outside, and less light when it rains.
        this.scene.background = greySky(input.sky);
        this.scene.backgroundIntensity = (input.sky === "rain" ? 1.6 : 2.4) * day;
      }
      if (night && !input.lamps) {
        // Only the moon lights the room.
        this.ambient.color.set(NIGHT.light);
        this.ambient.groundColor.copy(this.ambient.color).multiplyScalar(0.6);
        this.ambient.intensity = 0.4;
        this.scene.environmentIntensity = 0;
      }
      for (const r of level.rooms) {
        const look = input.rooms[r.id], standard = look && LOOKS[look.look], small = r.w * r.d < 7;
        const ceiling = buildCeiling(this.kit, r.w, r.d, input.home.ceiling, !small && (look?.ceiling ?? standard?.ceiling) === "cove",
          !small && hasCurtains(r.type) && (look?.fan ?? standard?.fan ?? false));
        ceiling.position.set(r.x + r.w / 2 - c.x, y, r.y + r.d / 2 - c.y);
        ceiling.name = r.id;
        this.inner.add(ceiling);
      }
    }
    const lit = room ?? null, on = lit && input.lamps;
    this.kit.switchLamps(!lit || input.lamps);
    // From above at night, the same light is higher and shines on the whole home.
    const above = !lit && input.lamps ? 1 - this.day : 0, high = Math.max(c.w, c.d) / 2 + 2;
    this.ceilingLight.intensity = on ? 5 : above * 2.4 * high ** 1.4;
    this.ceilingLight.distance = lit ? 9 : 0;
    // The ceiling is not drawn, but its shadow would keep this light out.
    this.ceilingLight.shadow.intensity = lit ? 1 : 0;
    this.ceilingLight.angle = lit ? 1.35 : Math.atan((Math.hypot(c.w, c.d) / 2 + 1) / high);
    this.ceilingLight.color.set(this.colours.lamp);
    if (lit) {
      const x = lit.x + lit.w / 2 - c.x, z = lit.y + lit.d / 2 - c.y;
      this.ceilingLight.position.set(x, y + input.home.ceiling - 0.12, z);
      this.ceilingLight.target.position.set(x, y, z);
    } else {
      this.ceilingLight.position.set(0, y + high, 0);
      this.ceilingLight.target.position.set(0, y, 0);
    }
    const spots: THREE.Vector3[] = [];
    if (on) this.structure.traverse((o) => {
      if (!o.userData.lamp || spots.length >= this.wallLights.length) return;
      const p = o.getWorldPosition(new THREE.Vector3());
      if (Math.abs(p.y - y) < 3 && p.y > y && this.roomAt(p)?.id === lit.id) spots.push(p);
    });
    this.wallLights.forEach((l, i) => {
      l.intensity = spots[i] ? 0.7 : 0;
      l.color.set(this.colours.lamp);
      if (spots[i]) l.position.copy(spots[i]);
    });
  }

  /** Turn the night sky, so the moon is in the window that the person looks at. */
  private turnSky(input: SceneInput) {
    const room = this.standingIn(input), level = input.levels[input.levelIndex], c = homeCentre(level);
    if (!room || this.scene.background !== nightSky()) return;
    const ahead = this.controls.target.clone().sub(this.camera.position).setY(0).normalize();
    let best = -Infinity;
    for (const o of openingsOf(level, room, input.home.sharedSides)) {
      if (!o.toOutside || o.kind !== "window") continue;
      // The half of the window without glass, away from the frame in the middle.
      const flat = o.side === "top" || o.side === "bottom", part = o.width / 4;
      const to = new THREE.Vector3(o.x - c.x - (flat ? part : 0), 0, o.y - c.y - (flat ? 0 : part)).sub(this.camera.position).setY(0).normalize();
      if (to.dot(ahead) <= best) continue;
      best = to.dot(ahead);
      this.scene.backgroundRotation.y = Math.atan2(-to.z, to.x);
    }
  }

  /** What the photo needs. */
  private shot = () => {
    const input = this.input!, level = input.levels[input.levelIndex], c = homeCentre(level), y = this.floorY(input.levelIndex);
    const windows: Daylight[] = level.rooms.flatMap((r) => openingsOf(level, r, input.home.sharedSides)
      .filter((o) => o.toOutside && o.kind === "window").map((o) => {
        const [x, z] = INTO[o.side];
        return { at: new THREE.Vector3(o.x - c.x, y + (sillOf(o) + DOOR_TOP) / 2, o.y - c.y), into: new THREE.Vector3(x, 0, z), w: o.width, h: DOOR_TOP - sillOf(o) };
      }));
    const height = input.sun ? Math.sin(input.sun.altitude * RAD) : 1;
    const day = Math.min(1, Math.max(0, height * 5 + 0.15)) * { sunny: 1, cloudy: 0.6, rain: 0.35 }[input.sky];
    return { inside: !!input.inside, scene: this.scene, camera: this.camera, colours: this.colours, windows, day, lamps: input.lamps, sun: this.light, ready: this.kit.ready() };
  };

  dispose() {
    this.photo.dispose();
    this.stopWaiting();
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.rainFrame);
    cancelAnimationFrame(this.stepFrame);
    clearTimeout(this.stillTimer);
    this.resize.disconnect();
    this.canvas.removeEventListener("pointerdown", this.pointerDown);
    this.canvas.removeEventListener("pointermove", this.pointerMove);
    this.canvas.removeEventListener("pointerup", this.pointerUp);
    this.canvas.removeEventListener("pointercancel", this.pointerUp);
    this.controls.dispose();
    for (const group of [this.structure, this.furniture, this.air, this.sky, this.inner]) clear(group);
    this.roomLight.dispose();
    this.skyLight?.target.dispose();
    this.rain.geometry.dispose();
    (this.rain.material as THREE.Material).dispose();
    this.kit?.dispose();
    this.ghost.dispose();
    this.renderer.dispose();
  }

  floorY = (level: number) => level * ((this.input?.home.ceiling ?? 3) + SLAB);

  private paint = (hex: string) => this.kit.paint(hex);
  private plain = (hex: string) => this.kit.flat(hex);

  private addBox(
    parent: THREE.Object3D, at: [number, number, number], size: [number, number, number],
    look: THREE.Material | THREE.Material[], shadow = true,
  ) {
    const mesh = new THREE.Mesh(box, look);
    mesh.position.set(...at);
    mesh.scale.set(...size);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private buildStructure(input: SceneInput) {
    clear(this.structure);
    this.outerWalls = [];
    this.walls = [];
    this.outerDecor = [];
    for (const key of this.labels.keys()) if (key !== "north" && key !== "sun") this.labels.delete(key);
    this.blockers = [];
    const { home, levels, levelIndex } = input;
    if (this.onStreet(input)) {
      const building = this.building(input);
      this.structure.add(facade(this.kit, home, building, input.facade));
      const { group, blockers } = input.area === undefined ? street(this.kit, home, building)
        : surroundings(this.kit, building, input.area && toAround(input.area, input.northDeg));
      this.structure.add(group, land(this.kit, building.bottom, 260 + (building.top - building.bottom) * 6));
      this.blockers = blockers;
      return;
    }
    for (const level of levels.slice(0, levelIndex + 1)) this.buildLevel(input, level);

    const level = levels[levelIndex];
    const c = homeCentre(level);
    // The ceiling is not drawn, but it stops the sun. The light comes only through the windows.
    this.addBox(this.structure, [0, this.floorY(levelIndex) + home.ceiling + 0.05, 0], [c.w + OUTER, 0.1, c.d + OUTER], this.ghost);
    for (const r of level.rooms) {
      const point = (u: number, v: number, h: number) => new THREE.Vector3(r.x + r.w * u - c.x, this.floorY(levelIndex) + h, r.y + r.d * v - c.y);
      const parts = [0.2, 0.5, 0.8];
      this.labels.set(r.id, [point(0.5, 0.5, 0.9), ...[0.9, 2.1].flatMap((h) => parts.flatMap((u) => parts.map((v) => point(u, v, h))))]);
    }

    // Nothing is drawn under a flat. "Outside" shows it at its height in the building.
    if (home.kind !== "flat" && !input.showSky) {
      const ground = new THREE.Mesh(new THREE.CircleGeometry(16, 64), this.paint(this.colours.ground));
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -SLAB;
      ground.receiveShadow = true;
      this.structure.add(ground);
    }
    // With the sky, the land goes to the horizon.
    if (input.showSky && !input.inside) this.structure.add(land(this.kit, -SLAB));
  }

  private buildLevel({ home, wallColours, finishes, rooms, walls, closed, windFromDeg }: SceneInput, level: Level) {
    const colourOf = (id: string, side: Side) => wallColours[`${id}:${side}`] ?? (rooms[id] ? LOOKS[rooms[id].look].wall : this.colours.wall);
    const group = new THREE.Group();
    group.position.y = this.floorY(level.index);
    group.userData.level = level.index;
    this.structure.add(group);
    const c = homeCentre(level);
    const H = home.ceiling;
    this.addBox(group, [0, -SLAB / 2 - 0.005, 0], [c.w + OUTER, SLAB, c.d + OUTER], this.paint(this.colours.slab));

    for (const r of level.rooms) {
      const finish = finishes[r.id] ?? roomFinish(r, rooms[r.id]);
      this.addFloor(group, finish, r.x - c.x, r.y - c.y, r.w, r.d);
    }

    for (const { x1, y1, x2, y2 } of level.patches ?? []) {
      // The strip gets the floor of a room beside it.
      const beside = level.rooms.find((r) => r.x <= x2 + 0.01 && r.x + r.w >= x1 - 0.01 && r.y <= y2 + 0.01 && r.y + r.d >= y1 - 0.01);
      if (beside) this.addFloor(group, finishes[beside.id] ?? roomFinish(beside, rooms[beside.id]), x1 - c.x, y1 - c.y, x2 - x1, y2 - y1);
    }

    const traced = level.blocks?.length ? drawnWalls(level, H) : null;
    if (traced) this.addDrawnWalls(group, level, traced, colourOf, (o) => !closed.has(o.id) && (o.kind === "door" || windFromDeg !== null));

    const top = this.paint(this.colours.wallTop);
    for (const piece of traced ? [] : wallPieces(level)) {
      const { horizontal, at, a, b } = piece;
      const outer = !a || !b;
      const t = outer ? OUTER : INNER;
      // A balcony has a low railing. It never hides the home, so it stays when a person looks at it.
      const railing = outer && !!(a ?? b)?.room.balcony;
      const face = (f?: Face) => this.paint(f ? colourOf(f.room.id, f.side) : this.colours.outside);
      // Box faces: +x, -x, +y, -y, +z, -z
      const end = this.paint(outer ? this.colours.outside : this.colours.wall);
      const looks = horizontal ? [end, end, top, top, face(b), face(a)] : [face(b), face(a), top, top, end, end];
      const add = (from: number, to: number, y1: number, y2: number) => {
        if (to - from < 0.001 || y2 - y1 < 0.001) return;
        const mid = (from + to) / 2;
        const mesh = this.addBox(
          group,
          horizontal ? [mid - c.x, (y1 + y2) / 2, at - c.y] : [at - c.x, (y1 + y2) / 2, mid - c.y],
          horizontal ? [to - from, y2 - y1, t] : [t, y2 - y1, to - from],
          looks,
        );
        this.walls.push(mesh);
        mesh.userData.wall = { horizontal, a: a && wallKey(a), b: b && wallKey(b) };
        if (outer && !railing) {
          const sign = a ? 1 : -1;
          const normal = horizontal ? new THREE.Vector3(0, 0, sign) : new THREE.Vector3(sign, 0, 0);
          this.outerWalls.push({ mesh, normal, look: looks });
        }
      };
      const along = (o: Opening) => (horizontal ? o.x : o.y);
      const holes = level.openings
        .filter((o) => Math.abs((horizontal ? o.y : o.x) - at) < 0.01 && along(o) > piece.from && along(o) < piece.to)
        .sort((p, q) => along(p) - along(q));
      // The window of a balcony is only there for the sun and the air.
      if (railing) {
        add(piece.from, piece.to, 0, RAILING);
        continue;
      }
      // The corner of two outer walls.
      const extra = (end: number, limit: number) => (outer && horizontal && Math.abs(end - limit) < 0.01 ? OUTER / 2 : 0);
      let cursor = piece.from - extra(piece.from, c.x - c.w / 2);
      for (const o of holes) {
        const from = along(o) - o.width / 2, to = along(o) + o.width / 2;
        add(cursor, from, 0, H);
        const sill = sillOf(o);
        add(from, to, 0, sill);
        add(from, to, topOf(o), H);
        if (o.kind !== "passage") this.addLeaf(group, o, horizontal, c, sill, !closed.has(o.id) && (o.kind === "door" || windFromDeg !== null));
        cursor = to;
      }
      add(cursor, piece.to + extra(piece.to, c.x + c.w / 2), 0, H);
    }
    for (const r of level.rooms) if (!r.balcony) for (const side of SIDES) this.addWallDesign(group, home, level, r, side, rooms, walls, colourOf(r.id, side), traced?.walls);
  }

  private addFloor(parent: THREE.Object3D, finish: Finish, x: number, z: number, w: number, d: number) {
    const geometry = new THREE.PlaneGeometry(w, d);
    const uv = geometry.attributes.uv;
    // The texture position is in metres.
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * d);
    const floor = new THREE.Mesh(geometry, this.kit.floor(finish));
    floor.userData.floor = true;
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(x + w / 2, 0.002, z + d / 2);
    floor.receiveShadow = true;
    parent.add(floor);
  }

  /** The walls of an uploaded plan, at the place and with the thickness of the drawing. */
  private addDrawnWalls(
    group: THREE.Group, level: Level, { walls, frames }: { walls: DrawnWall[]; frames: Map<string, Frame> },
    colourOf: (id: string, side: Side) => string, isOpen: (o: Opening) => boolean,
  ) {
    const c = homeCentre(level), top = this.paint(this.colours.wallTop);
    for (const wall of walls) {
      const { x1, y1, x2, y2, low, high, horizontal, a, b, outer, railing } = wall;
      const face = (f?: Face) => this.paint(f ? colourOf(f.room.id, f.side) : outer ? this.colours.outside : this.colours.wall);
      const end = this.paint(outer ? this.colours.outside : this.colours.wall);
      const looks = horizontal ? [end, end, top, top, face(b), face(a)] : [face(b), face(a), top, top, end, end];
      const mesh = this.addBox(group, [(x1 + x2) / 2 - c.x, (low + high) / 2, (y1 + y2) / 2 - c.y], [x2 - x1, high - low, y2 - y1], looks);
      mesh.userData.wall = { horizontal, a: a && wallKey(a), b: b && wallKey(b) };
      if (!outer || railing) continue;
      const sign = a ? 1 : -1;
      this.outerWalls.push({ mesh, normal: horizontal ? new THREE.Vector3(0, 0, sign) : new THREE.Vector3(sign, 0, 0), look: looks });
    }
    for (const o of level.openings) {
      const frame = frames.get(o.id);
      if (!frame || o.kind === "passage") continue;
      const horizontal = level.rooms.some((r) => { const side = sideOf(r, o); return side === "top" || side === "bottom"; });
      this.addLeaf(group, horizontal ? { ...o, y: frame.at } : { ...o, x: frame.at }, horizontal, c, sillOf(o), isOpen(o), frame.thick);
    }
  }

  /** The design, the pictures and the curtains on one wall of a room. */
  private addWallDesign(
    parent: THREE.Group, home: Home, level: Level, r: Room, side: Side, rooms: SceneInput["rooms"], walls: SceneInput["walls"], colour: string, drawn?: DrawnWall[],
  ) {
    const c = homeCentre(level), b = boundary(r, side), H = home.ceiling;
    // Where the wall starts when a person looks at it: on the left. The local z axis goes into the room.
    const outer = !level.rooms.some((o) => o.id !== r.id && SIDES.some((s) => {
      const q = boundary(o, s);
      return q.horizontal === b.horizontal && Math.abs(q.at - b.at) < 0.01 && Math.min(q.to, b.to) - Math.max(q.from, b.from) > 0.01;
    }));
    const inset = (drawn ? insets(drawn, r)[side] : (outer ? OUTER : INNER) / 2) + 0.001;
    const place = {
      top: { x: r.x, z: r.y + inset, turn: 0 }, bottom: { x: r.x + r.w, z: r.y + r.d - inset, turn: Math.PI },
      left: { x: r.x + inset, z: r.y + r.d, turn: Math.PI / 2 }, right: { x: r.x + r.w - inset, z: r.y, turn: -Math.PI / 2 },
    }[side];
    const wall = buildRoomWall(this.kit, r, side, rooms, walls, H, colour, (s) => holesOf(level, r, s).map(({ o, hole }) => ({ window: o.kind === "window", hole })));
    wall.userData.key = `${r.id}:${side}`;
    wall.position.set(place.x - c.x, 0, place.z - c.y);
    wall.rotation.y = place.turn;
    parent.add(wall);
    if (outer) this.outerDecor.push({ group: wall, normal: new THREE.Vector3(...({ top: [0, 0, -1], bottom: [0, 0, 1], left: [-1, 0, 0], right: [1, 0, 0] }[side] as [number, number, number])) });
  }

  /** A door that turns, or a window that slides. */
  private addLeaf(group: THREE.Group, o: Opening, horizontal: boolean, c: { x: number; y: number }, sill: number, open: boolean, thick = OUTER) {
    const leaf = new THREE.Group();
    leaf.position.set(o.x - c.x, 0, o.y - c.y);
    leaf.rotation.y = horizontal ? 0 : -Math.PI / 2;
    const mid = (sill + DOOR_TOP) / 2, high = DOOR_TOP - sill, w = o.width;
    group.add(leaf);
    if (o.kind === "door" && w <= GLASS_DOOR) {
      const wood = this.kit.wood(), edge = this.kit.wood("walnut");
      for (const s of [-1, 1]) this.addBox(leaf, [s * (w / 2 - 0.02), mid, 0], [0.04, high, thick + 0.03], edge);
      this.addBox(leaf, [0, DOOR_TOP - 0.02, 0], [w, 0.04, thick + 0.03], edge);
      const hinge = new THREE.Group();
      hinge.userData.door = true;
      hinge.position.x = -w / 2 + 0.04;
      hinge.rotation.y = open ? -80 * RAD : 0;
      this.addBox(hinge, [(w - 0.08) / 2, mid - 0.02, 0], [w - 0.09, high - 0.05, 0.04], wood);
      for (const z of [-0.05, 0.05]) this.addBox(hinge, [w - 0.17, 1.02, z], [0.13, 0.02, 0.02], this.kit.black());
      leaf.add(hinge);
      return;
    }
    const frame = this.kit.black(), glass = this.kit.pane();
    for (const y of [sill + 0.02, DOOR_TOP - 0.02]) this.addBox(leaf, [0, y, 0], [w, 0.04, 0.09], frame);
    for (const s of [-1, 1]) this.addBox(leaf, [s * (w / 2 - 0.02), mid, 0], [0.04, high, 0.09], frame);
    // Two sheets of glass, one for each half. Their bars overlap a little in the middle, so no sky shows between them. Only the airflow view opens a window: then one sheet is behind the other.
    for (const s of [-1, 1]) {
      const x = open ? w / 4 : (s * w) / 4, z = s * 0.02;
      this.addBox(leaf, [x, mid, z], [w / 2 - 0.05, high - 0.08, 0.008], glass, false);
      for (const e of [-1, 1]) this.addBox(leaf, [x + e * (w / 4 - 0.014), mid, z], [0.03, high - 0.06, 0.025], frame);
    }
  }

  private buildFurniture({ home, levels, levelIndex, items, selectedItem, badItems }: SceneInput) {
    // An item that only moved keeps its shape, so a drag is quick.
    const before = new Map(this.furniture.children.map((g) => [g.userData.shape as string, g as THREE.Group]));
    const level = levels[levelIndex];
    const c = homeCentre(level);
    this.furniture.position.y = this.floorY(levelIndex);
    const drawn = level.blocks?.length ? drawnWalls(level, home.ceiling).walls : null;
    const sides = new Map(drawn ? level.rooms.map((r) => [r.id, insets(drawn, r)]) : []);
    for (const item of items) {
      if (!level.rooms.some((r) => r.id === item.roomId)) continue;
      const room = level.rooms.find((r) => r.id === item.roomId)!, f = footprint(item);
      const onWall = item.type !== "tvUnit" || hasWallBehind(level, room, item), bad = badItems.has(item.id), chosen = item.id === selectedItem;
      const shape = JSON.stringify([item.id, item.type, item.style, item.fabric, item.w, item.d, item.h, onWall, bad, chosen]);
      const kept = before.get(shape), group = kept ?? buildItem(this.kit, item, onWall);
      before.delete(shape);
      group.userData.shape = shape;
      // The plan has walls without thickness. Here the item stands in front of the wall and its design.
      const near = (low: number, high: number, from: number, to: number, before?: number, after?: number) => {
        // In an uploaded plan we know the face of each wall.
        const start = from + (before === undefined ? OUTER / 2 + 0.05 : before + 0.02), end = to - (after === undefined ? OUTER / 2 + 0.05 : after + 0.02);
        return high - low > end - start ? 0 : Math.max(0, start - low) - Math.max(0, high - end);
      }, side = sides.get(room.id);
      group.position.set(item.x - c.x + near(f.x1, f.x2, room.x, room.x + room.w, side?.left, side?.right), item.type === "hangingLamp" ? home.ceiling - item.h : 0, item.y - c.y + near(f.y1, f.y2, room.y, room.y + room.d, side?.top, side?.bottom));
      group.rotation.y = -item.rot * RAD;
      if (kept) continue;
      group.userData.item = item.id;
      if (bad) group.traverse((o) => { if (o instanceof THREE.Mesh && !o.userData.effect) o.material = this.paint(this.colours.bad); });
      if (chosen) {
        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(item.w + 0.06, item.h + 0.06, item.d + 0.06)),
          this.kit.make("selected", () => new THREE.LineBasicMaterial({ color: this.colours.selected })),
        );
        edges.position.y = item.h / 2 + 0.03;
        group.add(edges);
      }
      this.furniture.add(group);
    }
    for (const old of before.values()) {
      clear(old);
      old.removeFromParent();
    }
  }

  private buildAir({ home, levels, levelIndex, northDeg, closed, windFromDeg }: SceneInput) {
    clear(this.air);
    if (windFromDeg === null) return;
    const level = levels[levelIndex];
    const c = homeCentre(level);
    const look = this.plain(this.colours.wind);
    const seen = new Set<string>();
    for (const r of level.rooms) for (const o of openingsOf(level, r, home.sharedSides)) {
      if (!o.toOutside || closed.has(o.id) || seen.has(o.id) || !windEnters(o.side, northDeg, windFromDeg)) continue;
      seen.add(o.id);
      const [dx, dz] = INTO[o.side];
      const start = new THREE.Vector3(o.x - c.x - dx * 1.5, this.floorY(levelIndex) + 1.5, o.y - c.y - dz * 1.5);
      for (let i = 0; i < 3; i++) {
        const group = new THREE.Group();
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.32, 14), look);
        cone.rotation.x = Math.PI / 2;
        cone.position.z = 0.2;
        this.addBox(group, [0, 0, -0.1], [0.06, 0.06, 0.4], look, false);
        group.add(cone);
        group.rotation.y = Math.atan2(dx, dz);
        group.position.copy(start).add(new THREE.Vector3(dx * (0.2 + i), 0, dz * (0.2 + i)));
        this.air.add(group);
      }
    }
  }

  private direction({ azimuth, altitude }: SunPoint, northDeg: number) {
    const a = (azimuth - northDeg) * RAD, h = altitude * RAD;
    return new THREE.Vector3(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h));
  }

  private buildSky(input: SceneInput) {
    clear(this.sky);
    const { levels, levelIndex, northDeg, sun, sunPath, sky } = input, building = this.onStreet(input) ? this.building(input) : null;
    const y = building?.bottom ?? this.floorY(levelIndex);
    const c = homeCentre(levels[levelIndex]);
    const radius = Math.hypot(c.w, c.d) / 2 + 2;

    const north = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.9, 20), this.plain(this.colours.north));
    const n = this.direction({ azimuth: 0, altitude: 0 }, northDeg);
    north.position.copy(n).multiplyScalar(radius).setY(y);
    north.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    this.sky.add(north);
    this.labels.set("north", [north.position.clone().addScaledVector(n, 0.8)]);

    const strength = { sunny: 1, cloudy: 0.12, rain: 0.04 }[sky];
    this.ambient.color.set(this.colours.sky);
    this.ambient.groundColor.set(this.colours.earth);
    (this.rain.material as THREE.LineBasicMaterial).color.set(this.colours.rain);
    this.rain.visible = sky === "rain";
    if (this.rain.visible) this.fillRain(c, y - (building ? 0 : 1), (building ? building.top - y : 0) + 13);
    this.labels.delete("sun");
    if (!sun) {
      this.light.castShadow = false;
      this.light.color.set(this.colours.daylight);
      this.light.intensity = 1.1 * Math.max(strength, 0.4);
      this.light.position.set(6, y + 20, 9);
      this.daylight = { sunny: 2.8, cloudy: 1.9, rain: 1.3 }[sky];
      this.day = 1;
    } else {
      const up = Math.sin(sun.altitude * RAD);
      const day = Math.min(1, Math.max(0, up * 6 + 0.1));
      this.day = day;
      this.light.castShadow = true;
      this.light.color.set(this.colours.lowSun).lerp(new THREE.Color(this.colours.daylight), Math.min(1, Math.max(0, up * 2)));
      this.light.intensity = up > 0 ? 6.5 * Math.min(1, up * 4 + 0.15) * strength : 0;
      this.light.position.copy(this.direction(sun, northDeg)).multiplyScalar(35).add(new THREE.Vector3(0, y, 0));
      this.daylight = 0.5 + day * { sunny: 2.1, cloudy: 1.4, rain: 0.8 }[sky];

      const at = (p: SunPoint) => this.direction(p, northDeg).multiplyScalar(radius + 2).add(new THREE.Vector3(0, y, 0));
      const path = sunPath.filter((p) => p.altitude > 0).map(at);
      if (path.length > 1) {
        this.sky.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(path),
          this.kit.make("path", () => new THREE.LineBasicMaterial({ color: this.colours.sun, transparent: true, opacity: 0.55 }))));
      }
      // Clouds hide the sun.
      if (sun.altitude > 0 && sky === "sunny") {
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.45, 24, 16), this.plain(this.colours.sun));
        ball.position.copy(at(sun));
        this.sky.add(ball);
        this.labels.set("sun", [ball.position.clone()]);
      }
    }
    if (building) for (const key of ["north", "sun"]) this.labels.delete(key);
    // Here the open sky gives a large part of the light.
    if (building) this.light.intensity *= 0.68;
    // In the middle of the full building, so its shadow is complete.
    const middle = building ? (building.bottom + building.top) / 2 : y;
    this.light.position.y += middle - y;
    this.light.target.position.set(0, middle, 0);
  }

  /** Put the drops around the home, and not in it. */
  private fillRain(c: { w: number; d: number }, bottom: number, height: number) {
    const drops = this.rain.geometry.attributes.position as THREE.BufferAttribute;
    const wide = c.w / 2 + 0.4, deep = c.d / 2 + 0.4;
    for (let i = 0; i < DROPS; i++) {
      let x = 0, z = 0;
      while (Math.abs(x) < wide && Math.abs(z) < deep) {
        x = (Math.random() * 2 - 1) * (wide + RAIN_REACH);
        z = (Math.random() * 2 - 1) * (deep + RAIN_REACH);
      }
      const y = Math.random() * height;
      drops.setXYZ(i * 2, x, y, z);
      drops.setXYZ(i * 2 + 1, x + 0.03, y + DROP, z);
    }
    drops.needsUpdate = true;
    this.rain.position.y = bottom;
    this.rainHeight = height;
    this.slowRain = 0;
  }

  /** The rain falls. This draws only the picture: the labels and the walls stay as they are. */
  private fall = (now: number) => {
    this.rainFrame = 0;
    // The rain stops with less motion, on a slow device, and in a room, where a photo needs a still view.
    if (!this.rain.visible || this.input?.inside || this.slowRain > 8 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    this.rainFrame = requestAnimationFrame(this.fall);
    const gap = now - this.rainAt;
    if (gap < RAIN_MS) return;
    this.rainAt = now;
    if (gap > RAIN_SLOW_MS && gap < 1000) this.slowRain++;
    const drops = this.rain.geometry.attributes.position as THREE.BufferAttribute, by = (Math.min(gap, 100) / 1000) * RAIN_SPEED;
    for (let i = 0; i < DROPS; i++) {
      const y = drops.getY(i * 2) - by, from = y < 0 ? y + this.rainHeight : y;
      drops.setY(i * 2, from);
      drops.setY(i * 2 + 1, from + DROP);
    }
    drops.needsUpdate = true;
    if (!this.frame && !this.preparing) this.renderer.render(this.scene, this.camera);
  };

  private fit = () => {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!;
    if (!w || !h) return;
    this.ratio = Math.min(devicePixelRatio, w < 700 ? 1.5 : 2);
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    const first = this.camera.aspect === 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (first) this.resetCamera();
    this.requestRender();
  };

  private requestRender = () => {
    if (!this.frame) this.frame = requestAnimationFrame(this.render);
  };

  /** The view moves now. A short time after the last move it is still, and it gets one full drawing. */
  private move() {
    this.moving = true;
    clearTimeout(this.stillTimer);
    // A slow device has more time between two moves.
    this.stillTimer = window.setTimeout(() => {
      this.moving = false;
      this.requestRender();
    }, Math.max(STILL_MS, this.gap * 4));
  }

  private render = (now: number) => {
    this.frame = 0;
    const ratio = this.moving ? Math.min(this.ratio, Math.max(LEAST_RATIO, this.ratio * this.pace.scale)) : this.ratio;
    // In the same step as the drawing, so the empty canvas never shows.
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    // Each step of the turn asks for the next drawing.
    if (this.controls.autoRotate && !this.input?.inside && !this.held) this.controls.update();
    this.draw();
    // The next frame comes late when this one was too much work. The work for a photo does not count.
    if (this.moving && !this.photo.busy) requestAnimationFrame((next) => {
      if (document.hidden) return;
      this.gap = Math.min(next - now, 500);
      this.pace.add(this.gap);
    });
  };

  private draw() {
    if (!this.input || (this.preparing && this.onStreet(this.input))) return;
    if (this.arrived.size) {
      clear(this.furniture);
      this.buildFurniture(this.input);
      // The pictures and the shelves are a part of the walls.
      if ([...this.arrived].some((name) => name === "vase" || name in ART_MODELS)) this.buildStructure(this.input);
      this.arrived.clear();
    }
    if (this.input.inside) {
      // The controls go around their target. A head stays in its place, so one photo is correct for each turn.
      const back = this.eye.clone().sub(this.camera.position);
      this.camera.position.copy(this.eye);
      this.controls.target.add(back);
    }
    this.clearSight();
    // From above, do not draw the outer walls between the camera and the rooms.
    const eye = this.camera.position.clone().sub(this.controls.target).normalize();
    const solid = !!this.input.inside || !!this.input.outside || this.controls.getPolarAngle() > FROM_SIDE * RAD;
    const hidden = (normal: THREE.Vector3) => !solid && normal.dot(eye) > 0.12;
    for (const w of this.outerWalls) w.mesh.material = hidden(w.normal) ? this.ghost : w.look;
    for (const d of this.outerDecor) d.group.visible = !hidden(d.normal);
    // A wall that hides from the camera also changes the shadows.
    const key = this.outerWalls.map((w) => +hidden(w.normal)).join("");
    if (this.sceneChanged || key !== this.shadowKey) this.renderer.shadowMap.needsUpdate = true;
    this.shadowKey = key;
    this.renderer.render(this.scene, this.camera);
    this.photo.wait(this.input.inside ? this.shot : null, this.camera, this.sceneChanged, this.pace.fullMs);
    this.sceneChanged = false;

    const { clientWidth, clientHeight } = this.canvas;
    const spots = new Map<string, { x: number; y: number; visible: boolean; partly: boolean }>();
    const drawn = this.walls.filter((w) => w.material !== this.ghost), sight = new THREE.Raycaster();
    const seen = (position: THREE.Vector3) => {
      const way = position.clone().sub(this.camera.position);
      sight.far = way.length();
      sight.set(this.camera.position, way.normalize());
      return !sight.intersectObjects(drawn, false).length;
    };
    // The walls in front of a label need the most time here, so a view that moves looks for them less often.
    if (!this.moving || performance.now() - this.seenAt > LOOK_MS) {
      this.seen.clear();
      this.seenAt = performance.now();
    }
    const placeOf = (points: THREE.Vector3[]) => {
      // A label is on the part of the room that shows. With only a corner of the room, it has no label.
      let position: THREE.Vector3 | null = this.input!.inside ? null : points[0];
      const partly = !!position && !seen(position);
      if (partly) {
        const open = points.slice(1).filter(seen);
        position = open.length * 6 > points.length ? open.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(open.length) : null;
      }
      return { position, partly };
    };
    for (const [key, points] of this.labels) {
      // From the side, a room name would hang on the outer wall.
      if (solid && key !== "north" && key !== "sun") continue;
      const { position, partly } = this.seen.get(key) ?? placeOf(points);
      this.seen.set(key, { position, partly });
      if (!position) continue;
      const p = position.clone().project(this.camera);
      spots.set(key, {
        x: ((p.x + 1) / 2) * clientWidth, y: ((1 - p.y) / 2) * clientHeight,
        partly, visible: p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1,
      });
    }
    this.events.onLabels(spots);
    this.events.onCompass?.(this.controls.getAzimuthalAngle() / RAD - this.input.northDeg);
    if (this.events.onPose) {
      const c = homeCentre(this.input.levels[this.input.levelIndex]), to = this.controls.target, from = this.camera.position;
      this.events.onPose(this.input.inside ? { x: from.x + c.x, y: from.z + c.y, angle: Math.atan2(to.z - from.z, to.x - from.x) / RAD } : null);
    }
  }

  /**
   * One picture of a clip (F10), drawn at once: the eyes at `from`, and they look to `to`. Metres from the
   * middle of the home. Copy the canvas in the same step, because later it is empty.
   */
  shoot(from: THREE.Vector3, to: THREE.Vector3): HTMLCanvasElement {
    this.camera.position.copy(from);
    this.eye.copy(from);
    this.controls.target.copy(to);
    if (this.input?.inside) {
      this.controls.target.sub(from).normalize().multiplyScalar(0.05).add(from);
      this.camera.lookAt(this.controls.target);
    } else this.controls.update();
    // The arrow to the north and the ball of the sun are help for a person, not a part of the home.
    this.sky.visible = false;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    // Nobody reads the labels of a clip, so do not look for them at each picture.
    this.moving = true;
    if (this.renderer.getPixelRatio() !== this.ratio) this.renderer.setPixelRatio(this.ratio);
    this.draw();
    return this.canvas;
  }

  /** As `shoot`, but a photo with the real light. It fails on a device that cannot make one. */
  film(from: THREE.Vector3, to: THREE.Vector3, width: number, height: number): Promise<HTMLCanvasElement> {
    const walls = this.shadowKey;
    this.shoot(from, to);
    return this.photo.film(this.shot(), width, height, walls !== this.shadowKey);
  }

  /** From the street, hide each house, tree and car between the camera and the building. */
  private clearSight() {
    if (!this.blockers.length || !this.input) return;
    const { bottom, top, storeys } = this.building(), c = homeCentre(storeys[0].level), from = this.camera.position, ray = new THREE.Ray(from), close = from.distanceTo(this.controls.target) * 0.45, hit = new THREE.Vector3();
    const points = [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].flatMap(([x, z]) => [bottom + 0.8, (bottom + top) / 2, top].map((y) => new THREE.Vector3(x * c.w * 0.45, y, z * c.d * 0.45)));
    for (const { box, thing, ring } of this.blockers) {
      if (ring) {
        thing.visible = !(from.y < box.max.y && toRing([from.x, from.z], ring) < close) && !points.some((p) => standsBetween(ring, box.max.y, from, p));
        continue;
      }
      // Also a thing just in front of the camera, which would fill a part of the picture.
      thing.visible = box.distanceToPoint(from) > close && !points.some((p) => {
        ray.direction.copy(p).sub(from).normalize();
        return ray.intersectBox(box, hit) && hit.distanceTo(from) < p.distanceTo(from);
      });
    }
  }

  /** Take a photo of this view, on a device that does not do it by itself. */
  makePhoto() {
    this.photo.ask();
  }

  /** A copy of the view now, with a size that is good to send. Null when the graphics card gives no picture. */
  picture(): HTMLCanvasElement | null {
    if (!this.input || this.renderer.getContext().isContextLost()) return null;
    const { clientWidth, clientHeight } = this.canvas;
    const copy = document.createElement("canvas");
    const context = copy.getContext("2d");
    if (!context || !clientWidth || !clientHeight) return null;
    const size = this.renderer.getSize(new THREE.Vector2()), ratio = this.renderer.getPixelRatio();
    Object.assign(copy, pictureSize(clientWidth, clientHeight));
    try {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(copy.width, copy.height, false);
      this.draw();
      // The browser clears a drawing after this tick, so copy it at once.
      context.drawImage(this.canvas, 0, 0);
    } finally {
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(size.x, size.y, false);
      this.draw();
    }
    return copy;
  }

  /** The point of the plan that shows at this point of the screen. */
  floorAt(at: { clientX: number; clientY: number }): { x: number; y: number } | null {
    if (!this.input) return null;
    // A wall can hide the floor behind it. A small step back to the eye gives the room on this side of the wall.
    const point = this.hit(at, [this.structure])?.point.addScaledVector(this.ray(at).ray.direction, -0.05);
    const c = homeCentre(this.input.levels[this.input.levelIndex]);
    return point ? { x: point.x + c.x, y: point.z + c.y } : null;
  }

  private ray(event: { clientX: number; clientY: number }) {
    const r = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    // The camera can have moved since the last drawing.
    this.camera.updateMatrixWorld();
    ray.setFromCamera(
      new THREE.Vector2(((event.clientX - r.left) / r.width) * 2 - 1, 1 - ((event.clientY - r.top) / r.height) * 2),
      this.camera,
    );
    return ray;
  }

  private hit(event: { clientX: number; clientY: number }, targets: THREE.Object3D[] = [this.structure, this.furniture]) {
    return this.ray(event)
      .intersectObjects(targets, true)
      .find((h) => {
        // The ray also meets things that are not drawn.
        for (let o: THREE.Object3D | null = h.object; o; o = o.parent) if (!o.visible) return false;
        return h.object instanceof THREE.Mesh && h.object.material !== this.ghost && !h.object.userData.effect;
      });
  }

  private pointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !event.isPrimary) return;
    this.down = { x: event.clientX, y: event.clientY };
    const hit = this.hit(event);
    let object: THREE.Object3D | null = hit?.object ?? null;
    while (object && !object.userData.item) object = object.parent;
    // Inside, a drag turns the head. Only the selected item moves.
    // From the street, a drag only turns the building.
    if (!hit || !object || this.input?.fixed || (this.input && this.onStreet(this.input)) || (this.input?.inside && object.userData.item !== this.input.selectedItem)) return;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -hit.point.y);
    this.drag = { id: object.userData.item, plane, dx: object.position.x - hit.point.x, dz: object.position.z - hit.point.z };
    this.controls.enabled = false;
    this.canvas.setPointerCapture(event.pointerId);
    this.events.onSelectItem(this.drag.id);
  };

  private pointerMove = (event: PointerEvent) => {
    if (!this.drag || !this.input || !this.down) return;
    if (Math.hypot(event.clientX - this.down.x, event.clientY - this.down.y) < 4) return;
    const point = this.ray(event).ray.intersectPlane(this.drag.plane, new THREE.Vector3());
    const item = this.input.items.find((i) => i.id === this.drag!.id);
    if (!point || !item) return;
    this.move();
    const c = homeCentre(this.input.levels[this.input.levelIndex]);
    const f = footprint(item), w = f.x2 - f.x1, d = f.y2 - f.y1;
    // The edges move in steps of 5 cm, so the item can touch a wall exactly.
    const snap = (value: number, half: number, min: number, max: number) =>
      Math.round((Math.min(max, Math.max(min, value)) - half) * 20) / 20 + half;
    this.events.onMoveItem(
      item.id,
      snap(point.x + this.drag.dx + c.x, w / 2, c.x - c.w / 2, c.x + c.w / 2),
      snap(point.z + this.drag.dz + c.y, d / 2, c.y - c.d / 2, c.y + c.d / 2),
    );
  };

  /** Go to a point of the floor, and keep the direction of the eyes. */
  private walk(to: THREE.Vector3) {
    const ahead = this.controls.target.clone().sub(this.camera.position).multiplyScalar(20);
    this.look(to, to.clone().add(ahead));
    this.endDrag();
    const room = this.roomAt(to);
    if (room && room.id !== this.input?.inside) this.events.onEnter(room.id);
  }

  /** Turn the view around the home, until it is off again. */
  spin(on: boolean) {
    this.controls.autoRotate = on;
    this.controls.autoRotateSpeed = 0.8;
    this.requestRender();
  }

  /** Walk with a key: the arrows, or W, A, S and D. */
  press(code: string) {
    this.keys.add(code);
    this.startSteps();
  }
  release(code: string) {
    this.keys.delete(code);
  }
  /** Walk with the round control, from -1 to 1. y is forward. */
  push(x: number, y: number) {
    this.stick = { x, y };
    this.startSteps();
  }
  halt() {
    this.keys.clear();
    this.stick = { x: 0, y: 0 };
  }

  private startSteps() {
    if (this.stepFrame || !this.input?.inside) return;
    this.stepAt = performance.now();
    this.stepFrame = requestAnimationFrame(this.step);
  }

  private step = (now: number) => {
    this.stepFrame = 0;
    const on = (...codes: string[]) => (codes.some((code) => this.keys.has(code)) ? 1 : 0);
    const ahead = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown") + this.stick.y;
    const side = on("KeyD") - on("KeyA") + this.stick.x, turn = on("ArrowLeft") - on("ArrowRight");
    if (!this.input?.inside || (!ahead && !side && !turn)) return;
    // After a long pause, for example in a different browser tab, nobody jumps.
    const time = Math.min(Math.max(now - this.stepAt, 0) / 1000, 0.25);
    this.stepAt = now;
    const look = this.controls.target.clone().sub(this.camera.position).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn * TURN_SPEED * time);
    const to = look.clone().setY(0).normalize();
    // Two keys at once are not faster than one.
    const reach = (SPEED * time) / Math.max(1, Math.hypot(ahead, side));
    const { solids: stops, floors } = this.ways();
    const spot = moveOnFloor(this.eye, (to.x * ahead - to.z * side) * reach, (to.z * ahead + to.x * side) * reach, stops, floors);
    this.eye.set(spot.x, this.eye.y, spot.z);
    this.camera.position.copy(this.eye);
    this.controls.target.copy(this.eye).add(look);
    this.controls.update();
    this.move();
    this.requestRender();
    const room = this.roomAt(this.eye);
    if (room && room.id !== this.input.inside) this.events.onEnter(room.id);
    this.stepFrame = requestAnimationFrame(this.step);
  };

  /** For a clip (F10): no open door hangs in the way of the camera. `way` is on the floor of the scene. */
  openWay(way: Spot[]) {
    const box = new THREE.Box3();
    this.structure.traverse((o) => {
      if (!o.userData.door) return;
      box.setFromObject(o).expandByScalar(NEAR_DOOR);
      o.visible = !way.some(({ x, z }) => x > box.min.x && x < box.max.x && z > box.min.z && z < box.max.z);
    });
    this.sceneChanged = true;
  }

  /** What stops a person on this floor, and where the floor is. */
  ways(): { solids: Rect[]; floors: Rect[] } {
    const { levels, levelIndex, items } = this.input!, level = levels[levelIndex], c = homeCentre(level);
    const rect = (x1: number, y1: number, x2: number, y2: number): Rect => ({ x1: x1 - c.x, x2: x2 - c.x, z1: y1 - c.y, z2: y2 - c.y });
    const stops: Rect[] = [];
    this.structure.children.find((group) => group.userData.level === levelIndex)?.traverse(({ userData, position: p, scale: s }) => {
      if (userData.wall && p.y - s.y / 2 < HEAD) stops.push({ x1: p.x - s.x / 2, x2: p.x + s.x / 2, z1: p.z - s.z / 2, z2: p.z + s.z / 2 });
    });
    const rooms = new Set(level.rooms.map((r) => r.id));
    for (const item of items) if (rooms.has(item.roomId)) stops.push(...solids(item).map((f) => rect(f.x1, f.y1, f.x2, f.y2)));
    return {
      solids: stops,
      floors: [...level.rooms.map((r) => rect(r.x, r.y, r.x + r.w, r.y + r.d)), ...(level.patches ?? []).map((f) => rect(f.x1, f.y1, f.x2, f.y2))],
    };
  }

  private endDrag() {
    if (this.drag) this.events.onDropItem?.();
    this.drag = null;
    this.down = null;
    this.controls.enabled = true;
  }

  private pointerUp = (event: PointerEvent) => {
    const click = this.down && Math.hypot(event.clientX - this.down.x, event.clientY - this.down.y) < 4;
    const hit = click && event.type === "pointerup" ? this.hit(event) : undefined;
    if (hit) {
      // A wall is the edge of two rooms. A small step back to the eye gives the room on this side.
      const room = this.roomAt(hit.point.clone().addScaledVector(this.ray(event).ray.direction, -0.05));
      if (room) this.events.onTapRoom(room.id);
    }
    if (click && !this.drag && event.type === "pointerup" && !(this.input && this.onStreet(this.input))) {
      let item: THREE.Object3D | null = hit?.object ?? null;
      while (item && !item.userData.item) item = item.parent;
      const id = item?.userData.item as string | undefined;
      const rug = this.input?.items.some((i) => i.id === id && i.type === "rug");
      if (this.input?.inside && hit && (hit.object.userData.floor || rug)) return this.walk(hit.point);
      if (id) return this.events.onSelectItem(id);
      let decor: THREE.Object3D | null = hit?.object ?? null;
      while (decor && !decor.userData.key) decor = decor.parent;
      const wall = hit?.object.userData.wall as { horizontal: boolean; a?: string; b?: string } | undefined;
      const n = hit?.face?.normal;
      const key = decor?.userData.key ?? (wall && n && (wall.horizontal ? (n.z > 0 ? wall.b : n.z < 0 ? wall.a : undefined) : n.x > 0 ? wall.b : n.x < 0 ? wall.a : undefined));
      if (key) this.events.onPickWall(key);
      else this.events.onSelectItem(null);
    }
    this.endDrag();
  };
}
