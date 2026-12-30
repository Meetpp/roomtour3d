"use client";

import { Component, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { CanvasFrame } from "@/features/plan-to-home/parts/three/canvas-frame";
import { usePrefersReducedMotion } from "@/features/plan-to-home/parts/three/use-tokens";
import { LandingStill } from "../landing-still";
import { Atmosphere } from "./atmosphere";
import { CameraRig } from "./camera-rig";
import { Car } from "./car";
import { FloorPlan } from "./floor-plan";
import { Garden } from "./garden";
import { House } from "./house";
import { LabelPins } from "./label-pins";
import { People } from "./people";
import { makeMaterials, readBrand } from "./materials";

/** The most pixels that the canvas starts with: about 1600 x 900. */
const MAX_PIXELS = 1_440_000;

/** Tells the page when the first picture of the house is on the screen. */
function FirstPicture({ onReady }: { onReady: () => void }) {
  const told = useRef(false);
  useFrame(({ gl, scene, camera }) => {
    if (told.current) return;
    told.current = true;
    // This runs before the drawing, so wait until the browser shows it.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      onReady();
      // The parts that show later get their shaders now. Without this, the tour stops for a moment when they come.
      if (!gl.getContext().isContextLost()) void gl.compileAsync(scene, camera);
    }));
  });
  return null;
}

function hasWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

function Still({ onFail }: { onFail: () => void }) {
  useEffect(onFail, [onFail]);
  return <LandingStill />;
}

/** The browser can take the graphics card away, for example after a sleep. The picture would then stay the same for the whole scroll. */
function OnLost({ again }: { again: () => void }) {
  const canvas = useThree((s) => s.gl.domElement);
  useEffect(() => {
    // The canvas also loses its card when React removes it. Then nothing is wrong.
    const lost = () => canvas.isConnected && again();
    canvas.addEventListener("webglcontextlost", lost);
    return () => canvas.removeEventListener("webglcontextlost", lost);
  }, [canvas, again]);
  return null;
}

/** So many new canvases after a lost one. Then the still picture. */
const MOST_TRIES = 3;

/** Shows the still picture when the scene stops with an error. */
class SceneBoundary extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <Still onFail={this.props.onFail} /> : this.props.children;
  }
}

function Scene({ light, still }: { light: boolean; still: boolean }) {
  const brand = useMemo(() => readBrand(), []);
  const materials = useMemo(() => makeMaterials(brand), [brand]);
  const get = useThree((s) => s.get);

  // The shadow is drawn again only when the sun moves. atmosphere.tsx asks for it.
  useEffect(() => {
    const { gl, invalidate } = get();
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [get, light]);

  return (
    <>
      <CameraRig still={still} />
      <Atmosphere brand={brand} materials={materials} light={light} still={still} />
      <House materials={materials} still={still} />
      <FloorPlan brand={brand} />
      <LabelPins still={still} />
      <Car brand={brand} />
      <People brand={brand} />
      <Garden materials={materials} light={light} />
    </>
  );
}

/**
 * The one canvas of the landing page. It stays behind the text for the whole scroll.
 * memo: a new render of <Canvas> sets the pixels back to `dpr`, and undoes what camera-rig.tsx lowered.
 */
export default memo(function LandingCanvas({ onReady, onFail }: { onReady: () => void; onFail: () => void }) {
  const still = usePrefersReducedMotion();
  // A small screen gets less grass, a smaller shadow and fewer pixels.
  const light = useMemo(() => window.innerWidth < 768, []);
  const works = useMemo(() => hasWebGL(), []);
  // A large screen starts with fewer pixels, so an ordinary laptop can follow.
  const most = useMemo(() => Math.min(1.5, Math.sqrt(MAX_PIXELS / (window.innerWidth * window.innerHeight))), []);
  const [tries, setTries] = useState(1);
  const again = useCallback(() => setTries((n) => n + 1), []);
  if (!works || tries > MOST_TRIES) return <Still onFail={onFail} />;
  return (
    <CanvasFrame label="Building the sample home">
      <SceneBoundary onFail={onFail}>
        <Canvas
          key={tries}
          shadows="percentage"
          frameloop="demand"
          dpr={[Math.min(1, most), most]}
          camera={{ fov: 42, near: 0.5, far: 320 }}
          resize={{ scroll: false, debounce: { scroll: 0, resize: 0 } }}
          aria-label="A 3D model of a sample two-storey house with a garden, a pool and people. As you scroll, the house is built from its floor plan, and the light and the weather change."
          role="img"
        >
          <Scene light={light} still={still} />
          <FirstPicture onReady={onReady} />
          <OnLost again={again} />
        </Canvas>
      </SceneBoundary>
    </CanvasFrame>
  );
});
