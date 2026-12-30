import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { MathUtils, type PerspectiveCamera, Vector3 } from "three";
import { AT_DOOR, INSIDE, ORBIT, sample, stage } from "../stage";

/** Slow turn of the first view: degrees to each side, and seconds for one full swing. */
const SWING = 2.5;
const SWING_SECONDS = 26;
/** Slower than this for each frame, in seconds, and the canvas draws fewer pixels. */
const SLOW_FRAME = 0.026;
const MIN_DPR = 0.65;
/** So many frames for one measurement. */
const SAMPLE = 20;
/** A longer gap is a pause between two scrolls, not a slow frame. Seconds. */
const PAUSE = 0.15;
/** The picture is still after this time without a move. It then gets every pixel of the screen. Milliseconds. */
const STILL_MS = 180;
const MOST_DPR = 2;
const UP = new Vector3(0, 1, 0);
/** The view angle outside, in degrees, and half of its height one metre away. */
const FOV = 42;
const HALF_VIEW = Math.tan(MathUtils.degToRad(FOV / 2));
/** The camera stays this near, in metres. The crowns of the tall trees in garden.tsx start at 25.9. */
const TREE_RING = 24.5;

/** Moves the camera: around and into the house from the scroll. */
export function CameraRig({ still }: { still: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  const size = useThree((s) => s.size);
  const setDpr = useThree((s) => s.setDpr);
  /** The pixels of a picture that moves, and the gaps of this measurement. The first frames build the shaders, so they do not count. */
  const pace = useRef({ dpr: 0, skip: SAMPLE, gaps: [] as number[] });
  const rest = useRef({ progress: -1, at: 0, timer: 0 });
  useEffect(() => () => window.clearTimeout(rest.current.timer), []);

  useEffect(() => {
    stage.redraw = invalidate;
    invalidate();
    return () => {
      stage.redraw = () => {};
    };
  }, [invalidate, size, still]);

  useFrame(({ camera: any, clock, viewport }, frame) => {
    const camera = any as PerspectiveCamera;
    const delta = Math.min(frame, 0.05);
    const p = stage.progress;
    const speed = pace.current, last = rest.current, now = performance.now();
    speed.dpr ||= viewport.dpr;
    // The first view swings and the rain falls, so those pictures always move.
    const moves = p !== last.progress || stage.dragging || Math.abs(stage.turn) > 0.001 || (!still && (p < 0.06 || stage.sky.rain > 0.02));
    if (moves) {
      if (speed.skip > 0) speed.skip -= 1;
      else if (frame < PAUSE && viewport.dpr === speed.dpr) speed.gaps.push(frame);
      if (speed.gaps.length === SAMPLE) {
        // The middle value, so one slow frame changes nothing.
        const usual = speed.gaps.sort((a, b) => a - b)[SAMPLE / 2];
        if (usual > SLOW_FRAME) speed.dpr = Math.max(MIN_DPR, speed.dpr > 1 ? 1 : speed.dpr * 0.8);
        speed.gaps = [];
      }
      last.progress = p;
      last.at = now;
      window.clearTimeout(last.timer);
      last.timer = window.setTimeout(invalidate, STILL_MS + 20);
    }
    // In the same step as the drawing, so the empty canvas never shows.
    const wanted = now - last.at > STILL_MS ? Math.max(speed.dpr, Math.min(window.devicePixelRatio, MOST_DPR)) : speed.dpr;
    if (viewport.dpr !== wanted) setDpr(wanted);

    const aspect = size.width / size.height;
    const lens = (fov: number, near: number) => {
      if (camera.fov === fov && camera.near === near) return;
      camera.fov = fov;
      camera.near = near;
      camera.updateProjectionMatrix();
    };

    if (!stage.dragging && p > 0.01) stage.turn = MathUtils.damp(stage.turn, 0, 1.5, delta);

    if (p < AT_DOOR) {
      const [angle, distance, height, tx, ty, tz] = sample(ORBIT, p, still);
      // Close to the door the lens gets wider, so the step inside has no jump.
      const near = still ? 0 : MathUtils.smoothstep(p, AT_DOOR - 0.09, AT_DOOR);
      // The swing fades out when the visitor starts to scroll.
      const calm = still ? 0 : Math.max(0, 1 - p / 0.06);
      const swing = Math.sin((clock.elapsedTime / SWING_SECONDS) * Math.PI * 2) * SWING * calm;
      // A narrow screen has to show more, so the house still fits. The camera steps back
      // as far as the trees, and a wider lens does the rest.
      const more = Math.min(1.75, Math.max(1, 1.45 / aspect));
      const step = Math.min(more, Math.max(1, TREE_RING / distance));
      const back = MathUtils.lerp(step, 1, near);
      const wide = MathUtils.radToDeg(Math.atan((HALF_VIEW * more) / step) * 2);
      lens(MathUtils.lerp(wide, 60, near), 0.3);
      const turn = MathUtils.degToRad(angle + swing) + stage.turn;
      // A view from above steps back mostly upwards, so the whole plan fits on a phone.
      const climb = 0.5 + MathUtils.smoothstep(height, 10, 16) * 0.5;
      camera.position.set(Math.sin(turn) * distance * back, height * (1 + (back - 1) * climb), Math.cos(turn) * distance * back);
      // On a phone the text takes the lower half, so the house moves up.
      const drop = aspect < 1 ? (1 - near) * 3.2 : 0;
      camera.lookAt(tx, ty - drop, tz);
      if (calm > 0) invalidate();
    } else {
      const [x, y, z, tx, ty, tz] = sample(INSIDE, p, still);
      lens(aspect < 1 ? 60 + MathUtils.smoothstep(p, AT_DOOR, AT_DOOR + 0.05) * 12 : 60, 0.06);
      camera.position.set(x, y, z);
      camera.lookAt(tx, ty, tz);
      // Dragging looks around the room.
      camera.rotateOnWorldAxis(UP, stage.turn);
    }
    if (Math.abs(stage.turn) > 0.001) invalidate();
  });
  return null;
}
