import * as THREE from "three";
import type { WebGPURenderer } from "three/webgpu";
import type { WebGPUPathTracer } from "three-gpu-pathtracer/webgpu";
import { isLowEnd, type Device } from "./device.ts";
import { mix, NIGHT, type Palette } from "./materials.ts";

// The view as a photo. Each ray of light is followed from the windows and the lamps around the room.
// The first photo shows all directions, so a person can look around in it. Then the photos get sharper.

/** An outside window: light comes in from here. */
export type Daylight = { at: THREE.Vector3; into: THREE.Vector3; w: number; h: number };
type Shot = {
  /** False from above: there the open sky lights the rooms, because they have no ceiling. */
  inside: boolean;
  scene: THREE.Scene; camera: THREE.PerspectiveCamera; colours: Palette; windows: Daylight[];
  /** From 0 (night) to 1 (a clear day). */
  day: number; lamps: boolean; sun: THREE.DirectionalLight;
  /** False while files of this room are still on their way. */
  ready: boolean;
};

/** "around" is a quick photo of all directions. "sharp" is only this view. "fine" is all directions with more detail. */
type Job = "around" | "sharp" | "fine";
const STILL_MS = 120;
/** With no file for this long, the photo starts without it. */
const FILES_MS = 8000;
/** Rays of light for each point. The photo shows at each of these steps, and the next step adds to the same photo. */
const SAMPLES: Record<Job, number[]> = { around: [3], sharp: [4, 18], fine: [6] };
/** A clip has some hundred photos, and the cleaning takes out the grain of this few rays. */
const CLIP_SAMPLES = 2;
/** The width of a photo of all directions, in points. */
const WIDTH = { around: 1792, fine: 3584 };
// The rows get closer together up and down, where a person looks less. That saves a third of the points.
// Both ends of the photo show a little of the other end, so the join between them does not show.
const OVERLAP = 1.04;
const heightOf = (width: number) => Math.round(width / Math.PI);

let breaks = 0;
/** A photo needs the full graphics card. While a clip is made (F10), all photos wait. Call the answer at the end. */
export function pausePhotos() {
  breaks++;
  return () => { breaks--; };
}

export class PhotoView {
  private renderer?: WebGPURenderer;
  private tracer?: WebGPUPathTracer;
  private scene = new THREE.Scene();
  private looks = new Map<THREE.Material, THREE.Material | null>();
  private camera = new THREE.PerspectiveCamera();
  /** 1 when the camera of the tracer looks in all directions. */
  private allRound = { value: 0 };
  /** The photo of all directions lies on a ball around the eyes, so a turn of the head needs no new photo. */
  private around = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private ball = new THREE.Scene();
  private have: "nothing" | "around" | "fine" = "nothing";
  private sharp = false;
  private at = new THREE.Vector3(NaN);
  /** The direction and the shape of the last view. */
  private view = "";
  private shot: (() => Shot) | null = null;
  private job: Job | null = null;
  /** A higher number stops the photo that is in work. */
  private run = 0;
  private stillAt = 0;
  private working = false;
  private stale = true;
  private staleAt = 0;
  private off = false;
  /** False on a slow device: there a photo starts only when a person asks for it. */
  private auto = true;
  private asked = false;
  /** Is there a graphics card for a photo? Known only after a question to the browser. */
  private card: "unknown" | "asking" | "yes" = "unknown";
  private canvas: HTMLCanvasElement;
  private onState: (busy: boolean, offer: boolean) => void;
  /** Set when the graphics card or the cleaning of the photo stops. Without this, the photo would wait for ever. */
  private broken: Error | null = null;
  /** True for a clip: there each photo is asked for. */
  private filming = false;

  /** `offer` is true when a person can ask for a photo of this view. With no canvas, there are no photos. */
  constructor(canvas: HTMLCanvasElement | null, onState: (busy: boolean, offer: boolean) => void) {
    this.canvas = canvas!;
    this.onState = onState;
    this.off = !canvas || !("gpu" in navigator);
  }

  /** True while a photo is in work. Then the live view is slower than usual. */
  get busy() {
    return this.working;
  }

  /** A person asks for a photo of this view. */
  ask() {
    if (this.off || !this.shot) return;
    this.asked = true;
    this.go();
  }

  /** Call it after each drawing of the live view. `shot` is null outside. `frameMs` is the time of a usual frame. */
  wait(shot: (() => Shot) | null, camera: THREE.PerspectiveCamera, sceneChanged: boolean, frameMs: number) {
    if (sceneChanged) this.staleAt = performance.now();
    this.stale ||= sceneChanged;
    this.shot = shot;
    if (this.off) return;
    this.auto = !isLowEnd(navigator as Device, frameMs);
    const { clientWidth, clientHeight } = this.canvas.parentElement!;
    const view = [clientWidth, clientHeight, ...camera.quaternion.toArray(), ...camera.projectionMatrix.elements].join();
    const same = view === this.view && this.at.equals(camera.position);
    this.view = view;
    // The same view again: the photo stays correct, also one that is in work.
    if (shot && same && !this.stale) return this.go();
    // Outside or at a new place, nobody asked for a photo yet.
    if (!shot || !this.at.equals(camera.position)) this.asked = false;
    if (!shot || this.stale || !this.at.equals(camera.position)) {
      // A different place or room: the old photo is wrong.
      this.run++;
      this.have = "nothing";
      this.at.copy(camera.position);
      // At once: the old photo must not hang over a view that moves.
      this.canvas.style.transitionDuration = "0s";
      this.canvas.style.opacity = "0";
    } else {
      // Only the head turned. A photo of all directions stays correct, also one that is in work.
      if (this.job === "sharp") this.run++;
      if (this.have !== "nothing") this.showAround(camera);
    }
    this.sharp = false;
    this.stillAt = performance.now() + STILL_MS;
    this.go();
  }

  /** The next photo to take, or null when nothing is left to do. */
  private next(): Job | null {
    const start = this.auto || this.asked;
    if (this.have === "nothing") return start ? "around" : null;
    return !this.sharp && start ? "sharp" : this.have === "around" ? "fine" : null;
  }

  private tell() {
    const inside = !!this.shot && !this.off;
    this.onState(inside && (this.auto ? this.have === "nothing" : this.asked), inside && !this.auto && this.card === "yes" && !this.asked && !this.sharp);
  }

  private async findCard() {
    this.card = "asking";
    const { gpu } = navigator as unknown as { gpu: { requestAdapter: () => Promise<unknown> } };
    if (await gpu.requestAdapter().catch(() => null)) this.card = "yes";
    else this.off = true;
    this.tell();
  }

  private go() {
    if (this.shot && !this.auto && this.card === "unknown") void this.findCard();
    this.tell();
    if (!this.working && this.shot && this.next()) {
      this.working = true;
      void this.work().catch((error) => {
        // No photo on this computer. The live view stays.
        console.warn("Photo view is off", error);
        this.off = true;
        this.canvas.style.opacity = "0";
        this.tell();
      }).finally(() => { this.working = false; });
    }
  }

  /** One photo after the other, until the best one is ready. */
  private async work() {
    // Only now, because these files are large.
    if (!this.tracer) await this.start();
    while (this.shot && !this.off && this.next()) {
      const rest = breaks ? 100 : this.stillAt - performance.now();
      if (rest > 0) {
        await new Promise((r) => setTimeout(r, rest));
        continue;
      }
      if (this.stale) {
        const shot = this.shot();
        // One photo with all the furniture, not a new one for each file that arrives.
        if (!shot.ready && performance.now() - this.staleAt < FILES_MS) {
          await new Promise((r) => setTimeout(r, 50));
          continue;
        }
        this.stale = false;
        // A camera waits longer at night.
        this.renderer!.toneMappingExposure = 1.3 + 2.4 * (1 - shot.day);
        this.build(shot);
        await this.tracer!.setScene(this.scene, this.camera);
        continue;
      }
      this.job = this.next();
      if (!this.job) return;
      await this.take(this.job, this.shot().camera);
      this.job = null;
    }
  }

  private async start() {
    const [{ WebGPURenderer, MeshBasicNodeMaterial }, { WebGPUPathTracer, OIDNDenoiser }, { initUNetFromURL }, tsl, { wgslTagFn, rayStruct, ndcToCameraRay }] = await Promise.all([
      import("three/webgpu"), import("three-gpu-pathtracer/webgpu"), import("oidn-webgpu"), import("three/tsl"), import("three-mesh-bvh/webgpu"),
    ]);
    const { gpu } = navigator as unknown as { gpu: { requestAdapter: () => Promise<unknown> } };
    if (!(await gpu.requestAdapter())) throw new Error("No WebGPU");
    const renderer = new WebGPURenderer({ canvas: this.canvas, alpha: false });
    await renderer.init();
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.setClearColor(0, 1);

    const look = new MeshBasicNodeMaterial({ side: THREE.BackSide, depthTest: false });
    const to = tsl.positionLocal.normalize();
    look.colorNode = tsl.texture(this.around.texture, tsl.vec2(tsl.equirectUV(to).x.sub(0.5).div(OVERLAP).add(0.5), to.y.oneMinus().div(2)));
    this.ball.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), look));

    // One camera for both kinds of photo, because a change of the camera takes a second.
    const world = tsl.uniform(new THREE.Matrix4()), inverse = tsl.uniform(new THREE.Matrix4()), allRound = tsl.uniform(0);
    this.allRound = allRound;
    Object.assign(this.camera, {
      getCameraRayFn: () => ({
        update: () => {
          world.value.copy(this.camera.matrixWorld);
          inverse.value.copy(this.camera.projectionMatrixInverse);
          return false;
        },
        fn: wgslTagFn/* wgsl */`
          fn getCameraRay( pixel: vec2u, sample: vec2f, resolution: vec2f, ray: ptr<function, ${rayStruct}> ) -> bool {
            let uv = ( vec2f( pixel ) + sample ) / resolution;
            if ( ${allRound} > 0.5 ) {
              let theta = ( uv.x - 0.5 ) * ${(2 * Math.PI * OVERLAP).toFixed(6)};
              let up = uv.y * 2.0 - 1.0;
              let flat = sqrt( 1.0 - up * up );
              ray.origin = ( ${world} * vec4f( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
              ray.direction = vec3f( flat * cos( theta ), up, flat * sin( theta ) );
              ray.maxDist = 0.0;
            } else {
              *ray = ${ndcToCameraRay}( uv * 2.0 - vec2f( 1.0 ), ${world}, ${inverse} );
            }
            return true;
          }
        `,
        getRayOriginBounds: null,
      }),
    });

    const tracer = new WebGPUPathTracer(renderer);
    Object.assign(tracer, { maxBounces: 5, dynamicLowRes: false, renderDelay: 0, fadeDuration: 0, clampIndirect: 6, frameBudget: 150_000, synchronizeRenderSize: false, renderToCanvas: false });
    // It takes the grain out of the photo.
    const cleaner = new OIDNDenoiser({ initUNetFromURL: async (...args: Parameters<typeof initUNetFromURL>) => {
      const net = await initUNetFromURL(...args), clean = net.tileExecute.bind(net);
      // Small steps leave time for the screen, but they wait for a timer, and that is slow behind a different tab. A clip cleans each photo in one step.
      if (this.filming) net.tileExecute = (work) => clean({ ...work, wholeImage: true });
      return net;
    }, auxWeightsUrl: "/3d/clean-photo.tza" });
    cleaner.addEventListener("error", ({ error }) => { this.broken = error; });
    tracer.setDenoiser(cleaner);
    void this.card3d(renderer).lost.then(() => { this.broken = new Error("The graphics card stopped"); });
    this.renderer = renderer;
    this.tracer = tracer;
    // The person left while the files were on their way.
    if (this.off && !this.filming) this.dispose();
  }

  /**
   * One photo of a clip (F10), also with no canvas in the page. The next line of the caller must copy the
   * photo, because later it is empty. `changed` is true when other walls show than in the photo before.
   */
  async film(shot: Shot, width: number, height: number, changed: boolean): Promise<HTMLCanvasElement> {
    this.filming = true;
    this.canvas ??= document.createElement("canvas");
    if (!this.tracer) await this.start();
    const tracer = this.tracer!, renderer = this.renderer!;
    this.camera.copy(shot.camera);
    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();
    if (this.stale || changed) {
      this.stale = false;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      tracer.setSize(width, height);
      Object.assign(tracer, { maxSamples: CLIP_SAMPLES, minSamples: CLIP_SAMPLES });
      renderer.toneMappingExposure = 1.3 + 2.4 * (1 - shot.day);
      this.build(shot);
      await tracer.setScene(this.scene, this.camera);
    }
    tracer.updateCamera();
    // No rest between the steps: then the graphics card slows down, and a clip needs two times longer.
    while (!tracer.complete) {
      if (this.broken) throw this.broken;
      tracer.renderSample();
      await this.card3d(renderer).queue.onSubmittedWorkDone();
    }
    tracer.renderTo(null);
    return this.canvas;
  }

  private card3d = (renderer: WebGPURenderer) =>
    (renderer.backend as unknown as { device: { lost: Promise<unknown>; queue: { onSubmittedWorkDone: () => Promise<void> } } }).device;

  private async take(job: Job, camera: THREE.PerspectiveCamera) {
    const tracer = this.tracer!, run = this.run, steps = SAMPLES[job];
    this.camera.copy(camera);
    this.camera.updateMatrixWorld();
    this.camera.updateProjectionMatrix();
    this.allRound.value = job === "sharp" ? 0 : 1;
    Object.assign(tracer, {
      maxSamples: steps[0],
      // The quick photo asks at each frame if it is complete.
      minSamples: job !== "fine" ? steps[0] : 1,
      // "fine" works while the person looks around, so it leaves time for the screen.
      // The whole browser shares the graphics card, so each step leaves it a part of every frame.
      targetFrameTime: job === "fine" ? 8 : 14,
    });
    if (job === "sharp") {
      this.fit();
      const { width, height } = this.canvas;
      tracer.setSize(width, height);
    } else tracer.setSize(WIDTH[job], heightOf(WIDTH[job]));
    // A new start, so an old photo never counts as the new one.
    tracer.updateCamera();
    for (const [i, samples] of steps.entries()) {
      if (i) tracer.maxSamples = samples;
      while (!tracer.complete) {
        // On a still page some browsers draw only one frame per second, so a timer also starts the next step.
        await new Promise((next) => { requestAnimationFrame(next); setTimeout(next, 40); });
        // "fine" gives way to the photo of a new view.
        if (run !== this.run || this.off || (job === "fine" && this.next() === "sharp" && performance.now() > this.stillAt)) return;
        if (this.broken) throw this.broken;
        if (breaks) continue;
        tracer.renderSample();
        // One step at a time. Steps that wait in a line would stop every window of the browser on a slow graphics card.
        await this.card3d(this.renderer!).queue.onSubmittedWorkDone();
      }
      if (job === "sharp") {
        tracer.renderTo(null);
        this.show();
      }
    }
    if (job === "sharp") {
      this.sharp = true;
      this.asked = false;
    } else {
      tracer.renderTo(this.around);
      this.have = job;
      // The live view turned on while this photo was in work.
      if (!this.sharp) this.showAround(camera);
    }
    this.show();
    this.tell();
  }

  private show() {
    this.canvas.style.transitionDuration = "";
    this.canvas.style.opacity = "1";
  }

  private showAround(camera: THREE.PerspectiveCamera) {
    this.fit();
    this.ball.position.copy(camera.position);
    this.renderer!.render(this.ball, camera);
  }

  private fit() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement!, renderer = this.renderer!;
    // About one million points is sharp enough and quick enough. A plain screen gets more points than it shows, so thin lines stay clean.
    const ratio = Math.min(Math.max(devicePixelRatio, 1.5), Math.sqrt(1_000_000 / (w * h)));
    if (this.canvas.width === Math.floor(w * ratio) && this.canvas.height === Math.floor(h * ratio)) return;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
  }

  /** A copy of the visible scene with real lamps. The shapes and the pictures are shared. */
  private build({ inside, scene, colours, windows, day, lamps, sun }: Shot) {
    for (const [source, look] of this.looks) if (look && look !== source) look.dispose();
    this.looks.clear();
    // As a camera does: the light of the room is white, so the paints keep their colour.
    const white = mix(colours.sky, colours.custom, 0.35);
    // The lamps are a little warmer than the light of the windows.
    const warm = mix(white, colours.lowSun, 0.22);
    this.scene.clear();
    scene.updateMatrixWorld();
    scene.traverseVisible((o) => {
      if (o.userData.beam && lamps) {
        const light = new THREE.SpotLight(warm, o.userData.beam, 0, 0.75, 1, 2);
        light.radius = 0.04;
        light.position.setFromMatrixPosition(o.matrixWorld);
        light.target.position.copy(light.position).add(new THREE.Vector3(0, -1, 0));
        this.scene.add(light, light.target);
      }
      if (!(o instanceof THREE.Mesh)) return;
      const looks = [o.material].flat().map((m: THREE.Material) => this.lookOf(m, lamps));
      if (looks.some((m) => !m)) return;
      const material = Array.isArray(o.material) ? (looks as THREE.Material[]) : looks[0]!;
      let copy: THREE.Mesh;
      if (o instanceof THREE.InstancedMesh) {
        copy = new THREE.InstancedMesh(o.geometry, material, 0);
        Object.assign(copy, { instanceMatrix: o.instanceMatrix, count: o.count });
      } else copy = new THREE.Mesh(o.geometry, material);
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(o.matrixWorld);
      this.scene.add(copy);
    });
    this.scene.environment = inside ? null : new THREE.Color(white).multiplyScalar(0.35 + 0.65 * day) as unknown as THREE.Texture;
    if (inside) for (const { at, into, w, h } of windows) {
      const light = new THREE.RectAreaLight(day > 0.1 ? white : NIGHT.light, lamps ? 0.25 + 11 * day : 0.8 + 4.5 * day, w, h);
      light.position.copy(at).addScaledVector(into, -0.12);
      light.lookAt(at.clone().add(into));
      // The light comes in, but a person sees the sky, with its sun or moon.
      light.visibleToCameraRays = !(scene.background instanceof THREE.Texture);
      this.scene.add(light);
    }
    if (sun.intensity > 0) {
      const light = new THREE.DirectionalLight(sun.color, sun.intensity * 1.2);
      light.position.copy(sun.position);
      light.target.position.copy(sun.target.position);
      this.scene.add(light, light.target);
    }
    // At night, the sky with the moon and the stars.
    this.scene.background = scene.background instanceof THREE.Texture ? scene.background : new THREE.Color(white).multiplyScalar(0.01 + 2 * day);
    this.scene.backgroundRotation.copy(scene.backgroundRotation);
    this.scene.backgroundIntensity = day > 0 ? 2.2 * day : 1;
    this.scene.updateMatrixWorld();
  }

  /** null for a thing that is only a trick of the live view, such as a painted shadow. */
  private lookOf(m: THREE.Material, lamps: boolean) {
    let look = this.looks.get(m);
    if (look === undefined) {
      look = m instanceof THREE.MeshStandardMaterial ? m : null;
      if (m.userData.live) look = null;
      else if (look && m.userData.glow) {
        const lamp = (m as THREE.MeshStandardMaterial).clone();
        lamp.emissiveIntensity = lamps ? m.userData.glow * 3 : 0;
        look = lamp;
      }
      this.looks.set(m, look);
    }
    return look;
  }

  dispose() {
    this.run++;
    this.shot = null;
    this.off = true;
    for (const [source, look] of this.looks) if (look && look !== source) look.dispose();
    this.around.dispose();
    this.tracer?.dispose();
    this.renderer?.dispose();
  }
}
