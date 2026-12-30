"use client";

import { useEffect, useRef } from "react";
import {
  usePrefersReducedMotion,
  useTokens,
  type Tokens,
} from "@/features/plan-to-home/parts/three/use-tokens";
import { cn } from "@/lib/utils";

/**
 * Slow liquid behind the home of the architect, with the height lines of a site survey on it.
 * The pointer pushes it. One WebGL shader and no library.
 *
 * DESIGN.md section 9 says that nothing loops. Hardik asked for this one background, so it is
 * the exception. It stays quiet: token colours only, it stops when nobody sees it, and with
 * reduced motion it is one still picture. Without WebGL the canvas of the page shows.
 */

const FRAME_MS = 1000 / 30;
/** The drawing is soft, so a large screen does not need each of its pixels. */
const MAX_WIDTH = 1280;
/** The moment that a person with reduced motion sees. */
const STILL_SECONDS = 40;

const VERTEX = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size;
uniform float time;
uniform vec2 pointer;
uniform float push;
uniform vec3 canvasColor;
uniform vec3 deepColor;
uniform vec3 crestColor;
uniform vec3 lineColor;
uniform vec3 glowColor;
out vec4 color;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float waves(vec2 p) {
  float sum = 0.0;
  float strength = 0.55;
  for (int i = 0; i < 3; i++) {
    sum += strength * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p;
    strength *= 0.42;
  }
  return sum;
}

void main() {
  vec2 p = gl_FragCoord.xy / size.y;
  vec2 away = p - pointer;
  float near = exp(-dot(away, away) * 9.0) * push;
  // The pointer turns the liquid around itself, and pushes it away a little.
  p += (vec2(-away.y, away.x) * 0.9 + away * 0.5) * near;

  float t = time * 0.045;
  vec2 q = p * 1.35;
  vec2 bend = vec2(waves(q + vec2(t, -t * 0.6)), waves(q + vec2(5.2 - t * 0.8, 1.3 + t)));
  vec2 flow = q + bend * 2.1 + vec2(t * 0.5, t * 0.3);
  float height = waves(flow) + near * 0.05;

  // Light from the top left on the slopes makes the surface look wet.
  vec2 slope = vec2(dFdx(height), dFdy(height)) * size.y;
  vec3 normal = normalize(vec3(-slope * 0.55, 1.0));
  float light = max(dot(normal, normalize(vec3(-0.5, 0.7, 0.55))), 0.0);
  float shine = pow(light, 14.0);

  float body = smoothstep(0.25, 0.8, height);
  vec3 mixed = mix(canvasColor, deepColor, body * 0.95);
  mixed = mix(mixed, crestColor, smoothstep(0.35, 1.0, light) * (0.25 + body * 0.75));
  mixed = mix(mixed, glowColor, shine * 0.38 + near * 0.12);

  // The height lines of a survey.
  float level = height * 16.0;
  float line = 1.0 - smoothstep(0.0, 1.3, abs(fract(level) - 0.5) / max(fwidth(level), 0.0001));
  mixed = mix(mixed, lineColor, line * (0.07 + near * 0.16));

  // Less than one step of colour: without it, dark colours show bands.
  mixed += (hash(gl_FragCoord.xy + fract(time)) - 0.5) / 200.0;
  color = vec4(mixed, 1.0);
}`;

/** "#rrggbb" from useTokens() to three numbers from 0 to 1. */
const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

function compile(gl: WebGL2RenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

export function LiquidBackground({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tokens = useTokens();
  const still = usePrefersReducedMotion();
  const colors = useRef<Tokens>(tokens);
  const redraw = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!canvas || !gl) return;
    const program = compile(gl);
    if (!program) return;

    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    // One triangle that is larger than the canvas.
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "corner");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    const at = (name: string) => gl.getUniformLocation(program, name);
    const uniforms = {
      size: at("size"), time: at("time"), pointer: at("pointer"), push: at("push"),
      canvasColor: at("canvasColor"), deepColor: at("deepColor"), crestColor: at("crestColor"),
      lineColor: at("lineColor"), glowColor: at("glowColor"),
    };

    let frame = 0;
    let last = 0;
    let seconds = STILL_SECONDS;
    let onScreen = true;
    // `x` and `y` follow the pointer late, which feels like liquid. 0 is the bottom left.
    const hand = { x: 0.8, y: 0.6, toX: 0.8, toY: 0.6, push: 0, toPush: 0 };

    const draw = () => {
      const c = colors.current;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uniforms.size, canvas.width, canvas.height);
      gl.uniform1f(uniforms.time, seconds);
      gl.uniform2f(uniforms.pointer, hand.x, hand.y);
      gl.uniform1f(uniforms.push, hand.push);
      gl.uniform3fv(uniforms.canvasColor, rgb(c["--background"]));
      gl.uniform3fv(uniforms.deepColor, rgb(c["--surface-1"]));
      gl.uniform3fv(uniforms.crestColor, rgb(c["--surface-3"]));
      gl.uniform3fv(uniforms.lineColor, rgb(c["--foreground"]));
      gl.uniform3fv(uniforms.glowColor, rgb(c["--accent"]));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    redraw.current = draw;

    const step = (now: number) => {
      frame = requestAnimationFrame(step);
      const passed = now - last;
      if (passed < FRAME_MS - 2) return;
      last = now;
      // After a pause the liquid continues from where it was.
      seconds += Math.min(passed, 100) / 1000;
      hand.x += (hand.toX - hand.x) * 0.07;
      hand.y += (hand.toY - hand.y) * 0.07;
      hand.push += (hand.toPush - hand.push) * 0.05;
      draw();
    };
    const run = () => {
      cancelAnimationFrame(frame);
      if (!still && onScreen && !document.hidden) frame = requestAnimationFrame(step);
    };

    const resize = () => {
      const { clientWidth, clientHeight } = canvas;
      if (!clientWidth || !clientHeight) return;
      const scale = Math.min(1, MAX_WIDTH / clientWidth);
      canvas.width = Math.round(clientWidth * scale);
      canvas.height = Math.round(clientHeight * scale);
      draw();
    };
    const move = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      hand.toX = (event.clientX - box.left) / box.height;
      hand.toY = 1 - (event.clientY - box.top) / box.height;
      hand.toPush = 1;
    };
    const leave = () => {
      hand.toPush = 0;
    };
    const lost = () => cancelAnimationFrame(frame);

    const sizes = new ResizeObserver(resize);
    sizes.observe(canvas);
    const sight = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      run();
    });
    sight.observe(canvas);
    document.addEventListener("visibilitychange", run);
    canvas.addEventListener("webglcontextlost", lost);
    if (!still) {
      window.addEventListener("pointermove", move, { passive: true });
      document.documentElement.addEventListener("pointerleave", leave);
    }

    return () => {
      cancelAnimationFrame(frame);
      redraw.current = () => {};
      sizes.disconnect();
      sight.disconnect();
      document.removeEventListener("visibilitychange", run);
      canvas.removeEventListener("webglcontextlost", lost);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, [still]);

  // A change of theme: a still picture has no next frame, so draw it again.
  useEffect(() => {
    colors.current = tokens;
    redraw.current();
  }, [tokens]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={cn("pointer-events-none animate-[var(--animate-fade-in)]", className)}
    />
  );
}
