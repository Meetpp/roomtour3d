import { MercatorCoordinate, type CustomLayerInterface, type Map as MapView } from "mapbox-gl";
import * as THREE from "three";
import type { Point } from "../../plan-on-map";
import type { Home } from "../../sample";
import { palette, shade } from "@/features/F4-F8/materials";
import { floorParts, lightOf, markBoxes, toSun, type Look, type SunPoint } from "../three/building";
import type { Box, HomeModel } from "../three/geometry";
import { floorColour } from "../three/materials";
import type { Tokens } from "../three/use-tokens";

/**
 * `rooms` shows the home from above with its walls. `building` shows all floors, with this home marked. Level null: no mark.
 * `shift` keeps the pin on the middle of the full plan, when the block is only a part of it. Metres.
 */
export type Shape = { kind: "rooms" } | {
  kind: "building"; levels: number; level: number | null; shift?: [number, number];
  balconies: readonly string[];
  /** The colour of the outer walls. Null: the standard one. */
  colour: string | null;
};
export const ROOMS: Shape = { kind: "rooms" };

/** The photo lies at height 0, and the floor of the home must not share that height. */
const LIFT = 0.15;
/** Further away the building is smaller than a pixel. The round globe also ends before this. */
const FROM_ZOOM = 10;

/** The same Three.js model as the 3D screens, drawn inside the map at its real size and place. */
export function createBuildingLayer(id: string) {
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const body = new THREE.Group();
  body.position.y = LIFT;
  // Inside the body, so it turns with the building.
  const shift = new THREE.Group();
  body.add(shift);
  // A light is white. Only a material has a colour (DESIGN.md section 10).
  const sun = new THREE.DirectionalLight("white", 2.4);
  sun.position.set(-70, 90, 35);
  const sky = new THREE.HemisphereLight("white", "white", 1.1);
  scene.add(body, sun, sky);

  let renderer: THREE.WebGLRenderer | null = null;
  let map: MapView | null = null;
  let at: Point | null = null;

  const clear = () => {
    for (const child of [...shift.children]) {
      shift.remove(child);
      if (!(child instanceof THREE.InstancedMesh)) continue;
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
      child.dispose();
    }
  };

  function add(boxes: Box[], colour: string, { levels = 1, rise = 0, from = 0, glow = 0, opacity = 1 } = {}) {
    if (!boxes.length) return;
    // Lambert has no reflections. They need the place of the camera, and the map does not give it.
    const material = new THREE.MeshLambertMaterial({ color: colour, emissive: colour, emissiveIntensity: glow, transparent: opacity < 1, opacity, depthWrite: opacity === 1 });
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, boxes.length * levels);
    const place = new THREE.Matrix4();
    let index = 0;
    for (let level = 0; level < levels; level++) {
      for (const { position: [x, y, z], size } of boxes) {
        mesh.setMatrixAt(index++, place.makeScale(...size).setPosition(x, y + from + level * rise, z));
      }
    }
    // The camera matrix comes from the map, so Three.js cannot tell what is out of view.
    mesh.frustumCulled = false;
    shift.add(mesh);
  }

  const layer: CustomLayerInterface = {
    id,
    type: "custom",
    renderingMode: "3d",
    onAdd(view, gl) {
      map = view;
      renderer = new THREE.WebGLRenderer({ canvas: view.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false;
    },
    onRemove() {
      clear();
      renderer?.dispose();
      renderer = null;
      map = null;
    },
    render(gl, matrix) {
      if (!renderer || !map || !at || map.getZoom() < FROM_ZOOM) return;
      const origin = MercatorCoordinate.fromLngLat([at.lon, at.lat], 0);
      const metre = origin.meterInMercatorCoordinateUnits();
      // The scene has y up and z to the south. The map has z up and y to the south.
      const place = new THREE.Matrix4()
        .makeTranslation(origin.x, origin.y, origin.z)
        .scale(new THREE.Vector3(metre, -metre, metre))
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      camera.projectionMatrix.fromArray(matrix as number[]).multiply(place);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      renderer.resetState();
      // The map changes the size of the canvas, and Three.js does not hear about it.
      renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      renderer.render(scene, camera);
      renderer.resetState();
    },
  };

  return {
    layer,
    /** `northDeg` is the compass direction of the top of the plan. */
    place(point: Point | null, northDeg: number) {
      at = point;
      body.rotation.y = -THREE.MathUtils.degToRad(northDeg);
      map?.triggerRepaint();
    },
    /** The sun at this moment. The photo below always shows the day. */
    light(at: SunPoint) {
      const { sun: bright, sky: day } = lightOf(at);
      const [x, y, z] = toSun(at);
      sun.position.set(x, Math.max(y, 0.02), z).multiplyScalar(100);
      sun.intensity = 2.6 * bright;
      sky.intensity = 0.35 + 0.85 * day;
      map?.triggerRepaint();
    },
    draw(home: Home, model: HomeModel, shape: Shape, tokens: Tokens) {
      clear();
      const [east, south] = (shape.kind === "building" && shape.shift) || [0, 0];
      shift.position.set(east, 0, south);
      if (shape.kind === "building") {
        const { levels, level, balconies, colour } = shape;
        const colours = palette(tokens), wall = colour ?? colours.wall;
        const looks: Record<Look, string> = { wall, slab: shade(wall, 0.8), frame: colours.black, glass: colours.glass, rail: colours.black };
        for (const { look, boxes } of floorParts(model, balconies)) add(boxes, looks[look], { levels, rise: model.height });
        if (level !== null) {
          const { band, edges } = markBoxes(model), from = level * model.height;
          add(edges, tokens["--accent"], { from, glow: 0.7 });
          add(band, tokens["--accent"], { from, glow: 0.35, opacity: 0.25 });
        }
      } else {
        const colour = new Map(home.rooms.map((room) => [room.id, floorColour(room, tokens)]));
        for (const room of model.rooms) add([room.floor], colour.get(room.id) ?? tokens["--mat-floor-cool"]);
        add(model.gaps, tokens["--mat-floor-cool"]);
        add(model.rooms.flatMap((room) => room.walls), tokens["--mat-wall"]);
        add(model.rooms.flatMap((room) => room.panes.filter((pane) => pane.kind === "window").map((pane) => pane.box)), tokens["--mat-glass"]);
      }
      map?.triggerRepaint();
    },
  };
}
